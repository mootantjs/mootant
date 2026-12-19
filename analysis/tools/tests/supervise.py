"""Run a command as a child subreaper in a Linux container."""
import ctypes
import os
import subprocess
import sys

if ctypes.CDLL(None).prctl(36, 1, 0, 0, 0):
    raise OSError("PR_SET_CHILD_SUBREAPER")
child = subprocess.Popen(sys.argv[1:])
reaped = 0
while True:
    pid, status = os.wait()
    if pid == child.pid:
        child.returncode = os.waitstatus_to_exitcode(status)
        break
    reaped += 1
print("reaped", reaped, "command exit", child.returncode)
sys.exit(child.returncode)
