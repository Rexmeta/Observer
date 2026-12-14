"""Set PYTHONPATH to this directory only in offline acceptance checks."""

import socket, ipaddress

connect = socket.socket.connect


def local(self, dest):
    if (
        self.family in (socket.AF_INET, socket.AF_INET6)
        and not ipaddress.ip_address(dest[0]).is_loopback
    ):
        raise OSError("offline")
    return connect(self, dest)


socket.socket.connect = local
