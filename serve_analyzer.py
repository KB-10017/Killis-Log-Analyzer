"""Serve the analyzer files without browser caching."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys


class NoCacheRequestHandler(SimpleHTTPRequestHandler):
    """Make clients request fresh HTML, CSS, and JavaScript on every load."""

    def end_headers(self):
        self.send_header(
            "Cache-Control",
            "no-store, no-cache, must-revalidate, max-age=0",
        )
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()


def main():
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python serve_analyzer.py <IPv4 address> <port>")

    host = sys.argv[1]
    port = int(sys.argv[2])
    project_folder = Path(__file__).resolve().parent
    request_handler = partial(
        NoCacheRequestHandler,
        directory=str(project_folder),
    )
    server = ThreadingHTTPServer((host, port), request_handler)

    print("Serving the current project files at http://{}:{}".format(host, port))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nAnalyzer web server stopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
