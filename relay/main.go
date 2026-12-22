// dilovod-relay: the real address of the computer that opened dilovod (1.6.3, ADR-0035).
//
// Docker Desktop replaces a visitor's address with its own gateway, so dilovod could not
// tell computers apart. This small program runs on the Windows server itself, takes the
// public ports (443, 80, 8080) and passes each connection to Caddy, which Docker publishes
// on 127.0.0.1 only, with a PROXY protocol header saying who connected.
//
//	dilovod-relay.exe -route :443=127.0.0.1:18443 -route :80=127.0.0.1:18080 \
//	    -route :8080=127.0.0.1:18088 -log C:\dilovod-data\logs\relay.log
//
// The control panel (deploy/start.ps1) runs it as the Windows task «dilovod relay».
// Built for Windows without a console window (-H windowsgui): everything goes to the log.
package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"os/signal"
	"strings"
)

var version = "dev" // set at build time: -ldflags "-X main.version=1.6.3"

type routeFlags []route

func (r *routeFlags) String() string { return fmt.Sprint(*r) }
func (r *routeFlags) Set(s string) error {
	rt, err := parseRoute(s)
	if err != nil {
		return err
	}
	*r = append(*r, rt)
	return nil
}

func main() {
	var routes routeFlags
	flag.Var(&routes, "route", "LISTEN=TARGET, repeat for every port (e.g. :443=127.0.0.1:18443)")
	logPath := flag.String("log", "", "log file (rotated at 2 MB); empty: standard error")
	maxConns := flag.Int("max-connections", 4000, "connections at once, the rest are refused")
	showVersion := flag.Bool("version", false, "print the version and exit")
	flag.Parse()
	if *showVersion {
		fmt.Println(version)
		return
	}

	var out io.Writer = os.Stderr
	if *logPath != "" {
		f, err := openLog(*logPath, 2<<20)
		if err != nil {
			fmt.Fprintln(os.Stderr, "log:", err)
			os.Exit(2)
		}
		out = f
	}
	logger := log.New(out, "", log.LstdFlags)
	if len(routes) == 0 {
		logger.Print("no -route given")
		os.Exit(2)
	}
	logger.Printf("dilovod-relay %s starting: %s", version, strings.Join(os.Args[1:], " "))

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	if err := newRelay(logger, *maxConns).serve(ctx, routes); err != nil {
		logger.Printf("stopped: %v", err)
		os.Exit(1)
	}
	logger.Print("stopped")
}
