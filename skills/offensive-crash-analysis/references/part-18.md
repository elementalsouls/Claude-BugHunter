# offensive-crash-analysis (continued - part 18)

```bash
cd ~/tuts/
# sudo apt remove rr
git clone --depth https://github.com/rr-debugger/rr.git
cd rr
mkdir build && cd build
sudo apt-get install ccache cmake make g++-multilib gdb lldb \
  pkg-config coreutils python3-pexpect manpages-dev git \
  ninja-build capnproto libcapnp-dev zlib1g-dev libzstd-dev
cmake -DPYTHON_EXECUTABLE=/usr/bin/python3 -DCMAKE_BUILD_TYPE=Release -Ddisable32bit=On ..
make -j$(nproc)
sudo make install

# IMPORTANT: Check system requirements
# rr depends on access to hardware performance counters (PMU).
# Newer rr + kernel combinations may require fewer sysctl changes.
# In VMs, you may need to enable PMU passthrough; otherwise consider the [rr.soft fork](https://github.com/sidkshatriya/rr.soft) (much slower).

# Check CPU features (verifies rr can work with your CPU)
rr cpufeatures
# Should output CPU feature flags to disable for deterministic replay

# If recording fails with perf_event permission issues:
cat /proc/sys/kernel/perf_event_paranoid
# If value is > 1, you may need to lower it (SYSTEM-WIDE, affects all users):
echo 1 | sudo tee /proc/sys/kernel/perf_event_paranoid

# Verify setup by recording a simple command
rr record /bin/ls
# Should show: "rr: Saving execution to trace directory..."
```

**Recording and Replaying Lab Binaries**:

```bash
cd ~/crash_analysis_lab

# Record stack overflow crash (test case 1)
rr record ./vuln_no_protect 1 $(python3 -c "print('A'*200)")
# Output:
# rr: Saving execution to trace directory `/home/user/.local/share/rr/vuln_no_protect-0'.

# Recording saved in ~/.local/share/rr/

# Replay in GDB with full time-travel capability
rr replay

# Now in GDB with reverse execution:
(gdb) continue          # Run forward to crash
# Program received signal SIGSEGV, Segmentation fault.
# 0x0000000000401225 in stack_overflow (...) at vulnerable_suite.c:11
# The crash occurs at the `ret` instruction trying to return to 0x4141414141414141
# RBP and return address are overwritten with 'A's (0x41)

(gdb) reverse-continue  # Go backward to previous signal/breakpoint
# Note: If SIGSEGV is the only event, this returns to the same crash point
# Use reverse-step/reverse-next to actually step backward through execution

(gdb) reverse-step      # Step backward one instruction (into functions)
(gdb) reverse-next      # Step over backward (skip function internals)
# Note: First reverse-step from crash may stay at same point, keep stepping
```

**Tracing Stack Overflow with rr**:

```bash
cd ~/crash_analysis_lab

# Step 1: Record the crash
rr record ./vuln_no_protect 1 $(python3 -c "print('A'*200)")

# Step 2: Replay and analyze
rr replay

# In GDB/Pwndbg:
(gdb) continue
# Crashes at ret instruction (0x401225) trying to return to 0x4141414141414141
# RIP points to the `ret`, stack shows overwritten return address

# Step 3: Use reverse-next to trace back through execution
(gdb) reverse-step
# May stay at crash point initially

(gdb) reverse-next
# Steps back to line 10 (after strcpy, before printf)
# Now at 0x401208 - you can see buffer already contains 'AAAA...'
# RBP is already corrupted: 0x4141414141414141

# Step 4: Set breakpoint and replay from start to catch corruption in action
(gdb) break stack_overflow
(gdb) run                # rr replays from beginning (back to _start)
(gdb) continue           # Hit the breakpoint
# Breakpoint 1, stack_overflow (input=0x7ffea8d6e8fe "AAA...") at vulnerable_suite.c:8

# Step 5: Now buffer is in scope - examine stack layout and save return address
(gdb) print &buffer
# $1 = (char (*)[64]) 0x7fff9aeb3a90

(gdb) info frame
# Shows: Saved registers: rbp at 0x7fff9aeb3ad0, rip at 0x7fff9aeb3ad8

(gdb) set $retaddr = $rbp + 8     # Save return address location to variable
(gdb) print/x $retaddr
# $2 = 0x7fff9aeb3ad8             # Verify it matches "rip at" from info frame

# Step 6: Break at strcpy call (avoids PLT resolution noise)
(gdb) break *0x401203             # Break right before strcpy@plt call
(gdb) continue
# Breakpoint hit at strcpy call - PLT for puts already resolved

# Step 7: Set watchpoint on saved return address and continue into strcpy
(gdb) watch *(long*)$retaddr      # Use saved variable
(gdb) continue
# Watchpoint triggers when strcpy overwrites the return address!

# Hardware watchpoint hit:
# Old value = 4199710                  # 0x40151e = main+153 (original return addr)
# New value = 4702111234474983745      # 0x4141414141414141 = 'AAAAAAAA'
# __strcpy_avx2 () at ../sysdeps/x86_64/multiarch/strcpy-avx2.S:198

# Step 8: Examine where we are - inside strcpy during the overflow
(gdb) bt
# #0  __strcpy_avx2 ()
# #1  stack_overflow (input=...) at vulnerable_suite.c:9
# #2  0x4141414141414141 in ?? ()   <-- Return address already corrupted!
```

**Tracing Use-After-Free with rr**:

```bash
cd ~/crash_analysis_lab

# Record UAF (test case 3)
rr record ./vuln_no_protect 3

# Replay and set watchpoint on heap allocation
rr replay

(gdb) break use_after_free
(gdb) continue
# Breakpoint hit at use_after_free()

(gdb) next  # Step to malloc
(gdb) next  # ptr = malloc(64)
(gdb) print ptr
# $1 = 0x1a1772a0 "Hello, World!"

# Watch this memory location
(gdb) watch *ptr
(gdb) continue
# Watchpoint triggers inside _int_free() at tcache_put()
# Old value = 72 'H'  (first byte of "Hello, World!")
# New value = 119 'w' (glibc overwrites with tcache metadata)
# This is the free() corrupting our data with freelist pointers

(gdb) continue
# Watchpoint triggers on UAF access!
# Old value = 119 'w'
# New value = 88 'X'
# Program read corrupted data - tcache pointer instead of original string

# Go back to find the exact UAF access
(gdb) reverse-continue
# Watchpoint triggers in reverse - takes us back to the UAF write!
# Old value = 88 'X'
# New value = 38 '&'
# RIP = 0x40132e (use_after_free+146) ◂— mov byte ptr [rax], 0x58
# Now we're at the exact instruction that wrote to freed memory

(gdb) bt
# #0  0x40132e in use_after_free () at vulnerable_suite.c:30  <- UAF write
# #1  main () at vulnerable_suite.c:67

# Continue reversing to find the free()
(gdb) reverse-continue
# Takes us back to tcache_put() inside _int_free()
# This is where the memory was freed
```

**Tracing Double-Free with rr**:

```bash
cd ~/crash_analysis_lab

# Record double-free (test case 4)
rr record ./vuln_no_protect 4

rr replay

(gdb) break free
(gdb) continue
# First free() call
(gdb) bt
# #0  free () ...
# #1  double_free () at vulnerable_suite.c:...

(gdb) continue
# Second free() call - CRASH or glibc detection
(gdb) bt
# Same pointer being freed again!

# Go back to see the first free
(gdb) reverse-continue
# Now at first free() - can examine state before corruption
```

#### rr vs TTD: When to Use Which

| Feature                | rr (Linux)                  | TTD (Windows)                 |
| ---------------------- | --------------------------- | ----------------------------- |
| **Platform**           | Linux only                  | Windows only                  |
| **Recording overhead** | ~5-10x                      | ~10-20x                       |
| **Trace size**         | Moderate                    | Large (GBs for long runs)     |
| **Query capability**   | Basic (GDB commands)        | Advanced (Data Model queries) |
| **Reverse execution**  | Full support                | Full support                  |
| **Multi-threaded**     | Yes (chaos mode for races)  | Yes                           |
| **Kernel debugging**   | No                          | No (user-mode only)           |
| **ARM64 support**      | Yes (v5.6+)                 | No (x64 only)                 |
| **IDE integration**    | VSCode (Midas), GDB         | WinDbg Preview                |
| **Best for**           | Linux apps, race conditions | Windows apps, complex queries |

**Decision Guide**:

- Analyzing Linux crash? → Use **rr**
- Analyzing Windows crash? → Use **TTD**
- Need to query "when did X change"? → TTD's data model is more powerful
- Hunting race conditions? → rr's chaos mode
- Limited resources/VM? → rr has lower overhead

**Don't use rr for**:

- Windows targets (use TTD instead)
- Kernel debugging (use KGDB/crash instead)
- Performance-sensitive recording (use Intel PT for lightweight tracing)
- GUI applications (high overhead on X11/Wayland)

### Taint Analysis Concepts

**What Is Taint Analysis?**:

- Mark input data as "tainted"
- Track taint propagation through execution
- Identify if crash involves tainted data

**Taint Sources** (where data comes from):

- Network input (recv, read from socket)
- File input (read, fread)
- User input (scanf, gets)
- Command-line arguments (argv)
- Environment variables (getenv)

**Taint Sinks** (where vulnerabilities occur):

- Memory operations (memcpy, strcpy)
- System calls (exec, system)
- Control flow (indirect jumps, function pointers)

**Manual Taint Tracking** (with GDB):

```bash
# Set breakpoint at input read
(gdb) break read
(gdb) run
# Breakpoint hit

# Note buffer address
(gdb) print buffer
$1 = 0x7fffffffe000

# Watch this memory
(gdb) watch *(long*)0x7fffffffe000

# Continue and see all accesses
(gdb) continue
# Watchpoint triggered at each use

# Build mental map of taint flow:
# read() → buffer → parse_header() → struct->field → vulnerable_function()
```

**Automated Taint Analysis** (Advanced):

Tools like Triton, libdft, or QEMU-based taint trackers can automate this,
but setup is complex. Manual analysis sufficient for most cases.

### Call Graph Analysis (Static Approach)

**Using IDA Pro**:

```bash
# View → Open subviews → Proximity browser
# Select function: handle_request
# View call graph

# Shows:
# main() → accept_connection() → handle_request() → process_header() → [CRASH]

# Right-click → Xrefs graph to
# Shows all paths to vulnerable function
```

**Using Ghidra**:

```bash
# Window → Function Call Graph
# Right-click function → Show Function Call Tree
# Trace from entry points (main, exported functions)
# to vulnerable function
```

**Scripting Call Graph** (IDA Python):

- as a task write a script to visualize or print call graph

### Ghidra Scripting for Crash Analysis

Ghidra's scripting capabilities are powerful for automating crash analysis tasks. Unlike IDA which requires a license, Ghidra is free and supports both Python (via Jython) and Java scripts.

**Basic Crash Context Script** (Python/Jython):

- fix the following script to make it work as you want

```python
# crash_context.py - Analyze crash location context
# Run via: Ghidra → Script Manager → Run

from ghidra.program.model.symbol import RefType
from ghidra.program.model.block import BasicBlockModel

def analyze_crash_location(crash_addr_str):
    """Analyze the context around a crash address"""

    crash_addr = toAddr(crash_addr_str)
    func = getFunctionContaining(crash_addr)

    if func is None:
        print("[!] Crash address not in a function")
        return

    print("=" * 60)
    print(f"Crash Analysis: {crash_addr_str}")
    print("=" * 60)

    # Function info
    print(f"\n[+] Function: {func.getName()}")
    print(f"    Entry: {func.getEntryPoint()}")
    print(f"    Size: {func.getBody().getNumAddresses()} bytes")

    # Get instruction at crash
    instr = getInstructionAt(crash_addr)
    if instr:
        print(f"\n[+] Crash Instruction:")
        print(f"    {crash_addr}: {instr}")

    # Find references TO this location (who calls/jumps here?)
    print(f"\n[+] References to crash location:")
    refs_to = getReferencesTo(crash_addr)
    for ref in refs_to:
        print(f"    {ref.getFromAddress()} -> {crash_addr} ({ref.getReferenceType()})")

    # Find references FROM this location (what does it access?)
    print(f"\n[+] References from crash instruction:")
    refs_from = getReferencesFrom(crash_addr)
    for ref in refs_from:
        print(f"    {crash_addr} -> {ref.getToAddress()} ({ref.getReferenceType()})")

    # Get basic block containing crash
    bbm = BasicBlockModel(currentProgram)
    block = bbm.getCodeBlockAt(crash_addr, monitor)
    if block:
        print(f"\n[+] Basic Block: {block.getFirstStartAddress()} - {block.getMaxAddress()}")

# Usage: Set crash address from debugger
crash_address = askString("Crash Address", "Enter crash RIP (e.g., 0x401234):")
analyze_crash_location(crash_address)
```

**Find Similar Vulnerable Patterns**:

- fix this script to make it work as you want

```python
# find_similar_bugs.py - Find code patterns similar to crash site
from ghidra.program.model.listing import CodeUnitIterator

def find_unchecked_copies(crash_func_name):
    """Find potentially similar bugs by pattern matching"""

    dangerous_funcs = ["strcpy", "strcat", "sprintf", "gets", "memcpy"]
    results = []

    for func_name in dangerous_funcs:
        func_addr = getSymbol(func_name, None)
        if func_addr is None:
            continue

        # Find all calls to this dangerous function
        refs = getReferencesTo(func_addr.getAddress())
        for ref in refs:
            if ref.getReferenceType().isCall():
                caller_func = getFunctionContaining(ref.getFromAddress())
                if caller_func:
                    results.append({
                        'dangerous_func': func_name,
                        'caller': caller_func.getName(),
                        'call_site': ref.getFromAddress()
                    })

    print(f"\n[+] Found {len(results)} calls to dangerous functions:")
    for r in results:
        print(f"    {r['caller']} calls {r['dangerous_func']} at {r['call_site']}")

    return results

find_unchecked_copies("vulnerable_function")
```

**Trace Data Flow to Crash** (Headless Mode):

- fix this script to make it work correctly
