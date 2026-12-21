package main

// The relay itself: listen on the server's public ports, pass every connection on to
// Caddy (Docker publishes it on 127.0.0.1 only) with a PROXY header in front (ADR-0035).
// It does not decrypt anything: HTTPS stays between the browser and Caddy.

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"strings"
	"sync"
	"time"
)

// route is one public port and where its connections go: «:443=127.0.0.1:18443».
type route struct {
	listen string
	target string
}

func parseRoute(s string) (route, error) {
	listen, target, ok := strings.Cut(s, "=")
	if !ok || listen == "" || target == "" {
		return route{}, fmt.Errorf("route %q: want LISTEN=TARGET, e.g. :443=127.0.0.1:18443", s)
	}
	for _, a := range []string{listen, target} {
		if _, _, err := net.SplitHostPort(a); err != nil {
			return route{}, fmt.Errorf("route %q: %w", s, err)
		}
	}
	return route{listen, target}, nil
}

type relay struct {
	log         *log.Logger
	dialTimeout time.Duration
	slots       chan struct{} // at most this many connections at once
	refused     rateLimited   // «Caddy does not answer» once a minute, not for every visit
}

func newRelay(logger *log.Logger, maxConns int) *relay {
	return &relay{log: logger, dialTimeout: 5 * time.Second, slots: make(chan struct{}, maxConns),
		refused: rateLimited{every: time.Minute}}
}

// serve listens on every route and relays until ctx ends. A port that cannot be opened
// stops everything with an error: the Windows task starts the relay again a minute later
// (port still held by the old Docker setup during an update, for example).
func (r *relay) serve(ctx context.Context, routes []route) error {
	var listeners []net.Listener
	closeAll := func() {
		for _, l := range listeners {
			_ = l.Close()
		}
	}
	for _, rt := range routes {
		l, err := net.Listen("tcp", rt.listen)
		if err != nil {
			closeAll()
			return fmt.Errorf("cannot listen on %s: %w", rt.listen, err)
		}
		listeners = append(listeners, l)
		r.log.Printf("listening on %s -> %s", l.Addr(), rt.target)
	}
	go func() { <-ctx.Done(); closeAll() }()

	var wg sync.WaitGroup
	errs := make(chan error, len(routes))
	for i, l := range listeners {
		wg.Add(1)
		go func(l net.Listener, target string) {
			defer wg.Done()
			errs <- r.accept(ctx, l, target)
		}(l, routes[i].target)
	}
	err := <-errs // the first listener to stop stops the others
	closeAll()
	wg.Wait()
	if ctx.Err() != nil {
		return nil
	}
	return err
}

func (r *relay) accept(ctx context.Context, l net.Listener, target string) error {
	for {
		c, err := l.Accept()
		if err != nil {
			if ctx.Err() != nil || errors.Is(err, net.ErrClosed) {
				return err
			}
			// out of sockets or similar: wait a moment instead of spinning
			r.log.Printf("accept on %s: %v", l.Addr(), err)
			time.Sleep(100 * time.Millisecond)
			continue
		}
		select {
		case r.slots <- struct{}{}:
		default:
			r.log.Printf("too many connections (%d), refused %s", cap(r.slots), c.RemoteAddr())
			_ = c.Close()
			continue
		}
		go func() {
			defer func() { <-r.slots }()
			r.handle(c, target)
		}()
	}
}

func (r *relay) handle(client net.Conn, target string) {
	defer func() {
		if p := recover(); p != nil {
			r.log.Printf("panic with %s: %v", client.RemoteAddr(), p)
		}
	}()
	defer client.Close()
	header, err := proxyHeader(tcpAddr(client.RemoteAddr()), tcpAddr(client.LocalAddr()))
	if err != nil {
		r.log.Printf("%s: %v", client.RemoteAddr(), err)
		return
	}
	server, err := net.DialTimeout("tcp", target, r.dialTimeout)
	if err != nil {
		if n, ok := r.refused.allow(); ok {
			r.log.Printf("dilovod does not answer at %s (Docker stopped?): %v; refused %d", target, err, n)
		}
		return
	}
	defer server.Close()
	if _, err := server.Write(header); err != nil {
		return
	}
	pipe(client, server)
}

// pipe copies both ways until both are done. When one side has sent everything it closes
// its write half on the other side, so a request that ends is not mistaken for a hang-up.
func pipe(a, b net.Conn) {
	var wg sync.WaitGroup
	wg.Add(2)
	go func() { defer wg.Done(); copyHalf(b, a) }()
	go func() { defer wg.Done(); copyHalf(a, b) }()
	wg.Wait()
}

func copyHalf(dst, src net.Conn) {
	_, err := io.Copy(dst, src)
	if cw, ok := dst.(interface{ CloseWrite() error }); ok && err == nil {
		_ = cw.CloseWrite()
		return
	}
	// a reset or an error: drop both, the other copy ends too
	_ = dst.Close()
	_ = src.Close()
}

func tcpAddr(a net.Addr) *net.TCPAddr {
	t, _ := a.(*net.TCPAddr)
	return t
}

// rateLimited lets one event through per period and counts the ones held back.
type rateLimited struct {
	mu    sync.Mutex
	every time.Duration
	last  time.Time
	count int
}

func (r *rateLimited) allow() (int, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.count++
	if time.Since(r.last) < r.every {
		return 0, false
	}
	n := r.count
	r.last, r.count = time.Now(), 0
	return n, true
}
