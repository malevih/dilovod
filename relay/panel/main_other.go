//go:build !windows

package main

func main() {} // Windows only: here so that go vet ./... runs on Linux
