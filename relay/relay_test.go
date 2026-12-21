package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"io"
	"log"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// readHeader is the receiving side, as Caddy reads it: the addresses, nothing else.
func readHeader(r *bufio.Reader) (src, dst *net.TCPAddr, err error) {
	fixed := make([]byte, 16)
	if _, err := io.ReadFull(r, fixed); err != nil {
		return nil, nil, err
	}
	if !bytes.Equal(fixed[:12], signature) || fixed[12] != cmdProxy {
		return nil, nil, fmt.Errorf("not a PROXY v2 header: % x", fixed)
	}
	body := make([]byte, binary.BigEndian.Uint16(fixed[14:16]))
	if _, err := io.ReadFull(r, body); err != nil {
		return nil, nil, err
	}
	size := 4
	if fixed[13] == tcp6 {
		size = 16
	} else if fixed[13] != tcp4 {
		return nil, nil, fmt.Errorf("family %x", fixed[13])
	}
	if len(body) != 2*size+4 {
		return nil, nil, fmt.Errorf("length %d for family %x", len(body), fixed[13])
	}
	src = &net.TCPAddr{IP: net.IP(body[:size]), Port: int(binary.BigEndian.Uint16(body[2*size:]))}
	dst = &net.TCPAddr{IP: net.IP(body[size : 2*size]), Port: int(binary.BigEndian.Uint16(body[2*size+2:]))}
	return src, dst, nil
}

func TestHeaderIPv4(t *testing.T) {
	h, err := proxyHeader(
		&net.TCPAddr{IP: net.ParseIP("10.0.5.23"), Port: 51234},
		&net.TCPAddr{IP: net.ParseIP("10.0.5.1"), Port: 443})
	if err != nil {
		t.Fatal(err)
	}
	want := append(append([]byte{}, signature...),
		0x21, 0x11, 0x00, 0x0C, 10, 0, 5, 23, 10, 0, 5, 1, 0xC8, 0x22, 0x01, 0xBB)
	if !bytes.Equal(h, want) {
		t.Fatalf("got  % x\nwant % x", h, want)
	}
}

func TestHeaderIPv6AndMixed(t *testing.T) {
	src := &net.TCPAddr{IP: net.ParseIP("fe80::1"), Port: 5000}
	dst := &net.TCPAddr{IP: net.ParseIP("10.0.5.1"), Port: 443}
	h, err := proxyHeader(src, dst)
	if err != nil {
		t.Fatal(err)
	}
	gotSrc, gotDst, err := readHeader(bufio.NewReader(bytes.NewReader(h)))
	if err != nil {
		t.Fatal(err)
	}
	if !gotSrc.IP.Equal(src.IP) || gotSrc.Port != 5000 || !gotDst.IP.Equal(dst.IP) || gotDst.Port != 443 {
		t.Fatalf("got %v -> %v", gotSrc, gotDst)
	}
	if _, err := proxyHeader(nil, dst); err == nil {
		t.Fatal("no source address must be an error")
	}
}

func TestParseRoute(t *testing.T) {
	if r, err := parseRoute(":443=127.0.0.1:18443"); err != nil || r.listen != ":443" || r.target != "127.0.0.1:18443" {
		t.Fatalf("%v %v", r, err)
	}
	for _, bad := range []string{"", ":443", "=127.0.0.1:1", ":443=", "443=127.0.0.1:1", ":443=localhost"} {
		if _, err := parseRoute(bad); err == nil {
			t.Errorf("%q must be refused", bad)
		}
	}
}

// lockedBuffer is the relay's log as the test reads it while the relay still writes.
type lockedBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *lockedBuffer) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

// startRelay runs the relay on a free port in front of target; returns its address.
func startRelay(t *testing.T, target string, maxConns int) (string, *lockedBuffer) {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := l.Addr().String()
	_ = l.Close()
	logs := &lockedBuffer{}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		done <- newRelay(log.New(logs, "", 0), maxConns).serve(ctx, []route{{addr, target}})
	}()
	t.Cleanup(func() {
		cancel()
		select {
		case err := <-done:
			if err != nil {
				t.Errorf("serve: %v", err)
			}
		case <-time.After(5 * time.Second):
			t.Error("relay did not stop")
		}
	})
	for i := 0; i < 100; i++ { // wait until it listens
		if c, err := net.Dial("tcp", addr); err == nil {
			_ = c.Close()
			return addr, logs
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("relay does not listen")
	return "", nil
}

// The server behind the relay gets the header with the client's address first, then the
// client's bytes; its answer comes back; closing one way is passed on (half-close).
func TestRelayPassesAddressAndBothWays(t *testing.T) {
	backend, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer backend.Close()
	type seen struct {
		src     *net.TCPAddr
		payload string
		err     error
	}
	got := make(chan seen, 2)
	go func() {
		for {
			c, err := backend.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				r := bufio.NewReader(c)
				src, _, err := readHeader(r)
				if err != nil {
					got <- seen{err: err}
					return
				}
				payload, _ := io.ReadAll(r) // ends only if the client's half-close got through
				if len(payload) == 0 {
					return // startRelay's probe: connected and left
				}
				_, _ = c.Write([]byte("answer:" + string(payload)))
				got <- seen{src: src, payload: string(payload)}
			}(c)
		}
	}()

	addr, _ := startRelay(t, backend.Addr().String(), 10)
	for _, msg := range []string{"GET / HTTP/1.1\r\n\r\n", strings.Repeat("x", 1<<20)} {
		c, err := net.Dial("tcp", addr)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := c.Write([]byte(msg)); err != nil {
			t.Fatal(err)
		}
		_ = c.(*net.TCPConn).CloseWrite()
		_ = c.SetReadDeadline(time.Now().Add(5 * time.Second))
		answer, err := io.ReadAll(c)
		_ = c.Close()
		if err != nil || string(answer) != "answer:"+msg {
			t.Fatalf("answer %d bytes, err %v", len(answer), err)
		}
		s := <-got
		if s.err != nil {
			t.Fatal(s.err)
		}
		local := c.LocalAddr().(*net.TCPAddr)
		if !s.src.IP.Equal(local.IP) || s.src.Port != local.Port {
			t.Fatalf("server saw %v, the client was %v", s.src, local)
		}
	}
}

// Docker is down: the visitor is dropped at once, and the log says so once, not per visit.
func TestTargetDown(t *testing.T) {
	l, _ := net.Listen("tcp", "127.0.0.1:0")
	dead := l.Addr().String()
	_ = l.Close()
	addr, logs := startRelay(t, dead, 10)
	for i := 0; i < 3; i++ {
		c, err := net.Dial("tcp", addr)
		if err != nil {
			t.Fatal(err)
		}
		_ = c.SetReadDeadline(time.Now().Add(5 * time.Second))
		if n, _ := c.Read(make([]byte, 1)); n != 0 {
			t.Fatal("expected the connection to be closed")
		}
		_ = c.Close()
	}
	time.Sleep(50 * time.Millisecond)
	if n := strings.Count(logs.String(), "does not answer"); n != 1 {
		t.Fatalf("logged %d times:\n%s", n, logs.String())
	}
}

func TestPortTakenStops(t *testing.T) {
	taken, _ := net.Listen("tcp", "127.0.0.1:0")
	defer taken.Close()
	err := newRelay(log.New(io.Discard, "", 0), 10).serve(context.Background(),
		[]route{{taken.Addr().String(), "127.0.0.1:1"}})
	if err == nil || !strings.Contains(err.Error(), "cannot listen") {
		t.Fatalf("got %v", err)
	}
}

func TestLogRotates(t *testing.T) {
	path := filepath.Join(t.TempDir(), "relay.log")
	l, err := openLog(path, 100)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 5; i++ {
		_, _ = l.Write([]byte(strings.Repeat("a", 40) + "\n"))
	}
	for _, p := range []string{path, path + ".1"} {
		info, err := os.Stat(p)
		if err != nil || info.Size() > 100 {
			t.Fatalf("%s: %v %v", p, info, err)
		}
	}
}
