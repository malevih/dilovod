package main

// PROXY protocol version 2 (https://www.haproxy.org/download/2.9/doc/proxy-protocol.txt):
// a short binary header the relay sends before the client's own bytes, so Caddy learns
// the address of the computer that connected. Binary on purpose: the address is 4 or 16
// bytes and a port is 2, so there is no text in it to inject anything into.

import (
	"encoding/binary"
	"errors"
	"net"
)

// signature starts every v2 header.
var signature = []byte{0x0D, 0x0A, 0x0D, 0x0A, 0x00, 0x0D, 0x0A, 0x51, 0x55, 0x49, 0x54, 0x0A}

const (
	cmdProxy = 0x21 // version 2, command PROXY
	tcp4     = 0x11 // AF_INET, STREAM
	tcp6     = 0x21 // AF_INET6, STREAM
)

// proxyHeader is the v2 header for a TCP connection from src to dst.
func proxyHeader(src, dst *net.TCPAddr) ([]byte, error) {
	if src == nil || dst == nil {
		return nil, errors.New("no address")
	}
	srcIP, dstIP := src.IP.To4(), dst.IP.To4()
	family := byte(tcp4)
	if srcIP == nil || dstIP == nil {
		// one side is IPv6: both go as 16 bytes (an IPv4 address in its IPv6 form)
		srcIP, dstIP = src.IP.To16(), dst.IP.To16()
		family = tcp6
		if srcIP == nil || dstIP == nil {
			return nil, errors.New("not an IP address")
		}
	}
	length := 2*len(srcIP) + 4
	h := make([]byte, 0, len(signature)+4+length)
	h = append(h, signature...)
	h = append(h, cmdProxy, family)
	h = binary.BigEndian.AppendUint16(h, uint16(length))
	h = append(h, srcIP...)
	h = append(h, dstIP...)
	h = binary.BigEndian.AppendUint16(h, uint16(src.Port))
	h = binary.BigEndian.AppendUint16(h, uint16(dst.Port))
	return h, nil
}
