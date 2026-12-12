#!/usr/bin/env python3
"""Serves a directory on all interfaces and prints the URLs to open, incl. the LAN IP."""
import functools
import http.server
import socket
import sys


def lan_ips():
    ips = set()
    # The interface used for outgoing traffic (no packet is actually sent).
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            ips.add(s.getsockname()[0])
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    return sorted(ip for ip in ips if not ip.startswith("127."))


def main():
    directory = sys.argv[1] if len(sys.argv) > 1 else "."
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 8000
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=directory)
    server = http.server.ThreadingHTTPServer(("0.0.0.0", port), handler)

    print(f"Serving {directory}/ on port {port}\n")
    print(f"  Local:    http://localhost:{port}/")
    for ip in lan_ips():
        print(f"  Network:  http://{ip}:{port}/")
    print(
        "\nNote: offline mode and installing the app (service worker) only work over\n"
        "https or localhost, not via the network IP. The game itself works.\n"
        "Press Ctrl+C to stop.\n"
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
