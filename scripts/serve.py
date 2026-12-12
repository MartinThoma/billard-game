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
    print(f"  Lokal:     http://localhost:{port}/")
    for ip in lan_ips():
        print(f"  Netzwerk:  http://{ip}:{port}/")
    print(
        "\nHinweis: Offline-Modus und Installation (Service Worker) funktionieren nur\n"
        "über https oder localhost, nicht über die Netzwerk-IP. Das Spiel selbst läuft.\n"
        "Beenden mit Strg+C.\n"
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nBeendet.")


if __name__ == "__main__":
    main()
