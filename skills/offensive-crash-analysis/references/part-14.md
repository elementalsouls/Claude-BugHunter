# offensive-crash-analysis (continued - part 14)

```bash
cd ~/crash_analysis_lab

# Method 1: Use a pipe to provide input, then attach
echo "LOOP" | ./hang_test 2 &
HANG_PID=$!
sleep 0.5  # Let it enter the loop

# Now attach and analyze
sudo gdb -batch -p $HANG_PID \
    -ex "bt" \
    -ex "x/5i \$pc" \
    -ex "detach" 2>&1

# Expected output shows we're IN the loop, not waiting for input:
#   #0  0x0000555555555375 in process_command (cmd=...) at src/hang_test.c:36
#   #1  0x000055555555551e in main () at src/hang_test.c:70
#
#   => 0x555555555375 <process_command+221>:  nop
#      0x555555555376 <process_command+222>:  jmp 0x555555555375
#
# The jmp-to-itself pattern confirms an infinite loop!

kill $HANG_PID 2>/dev/null

# Method 2: Interactive GDB with input redirection
# First ensure the input file exists (created earlier in this section):
echo "LOOP" > crashes/hang_input.txt

gdb ./hang_test
(gdb) run 2 < crashes/hang_input.txt
# Now Ctrl+C will catch it in the actual loop
^C
(gdb) bt
# #0  process_command (cmd=0x7fffffffdfd0 "LOOP\n") at src/hang_test.c:36
# #1  main () at src/hang_test.c:70
```

**Distinguishing Hang Types**:

```bash
cd ~/crash_analysis_lab

# 1. Blocked on I/O (NOT a bug - waiting for input)
gdb ./hang_test
(gdb) run 2
^C
(gdb) bt
# Shows: read() -> fgets() -> main()
# PC is in libc read(), program is WAITING not SPINNING
(gdb) info proc status
# CPU time will be near zero - not consuming CPU

# 2. True infinite loop (BUG - spinning CPU)
echo "LOOP" | ./hang_test 2 &
PID=$!; sleep 1
sudo gdb -batch -p $PID -ex "info proc status" 2>&1 | grep -E "utime|stime"
# Shows high CPU time - actively spinning
kill $PID

# 3. Mutex deadlock (multithreaded programs)
# Would show multiple threads in __lll_lock_wait
(gdb) info threads
# Thread 1: __lll_lock_wait()  <- waiting for lock
# Thread 2: __lll_lock_wait()  <- also waiting = DEADLOCK
```

**Testing Different Loop Patterns**:

```bash
cd ~/crash_analysis_lab

# Each LOOP variant creates a loop at a different source line
# This tests whether your deduplication correctly groups them

for pattern in LOOPA LOOPB LOOPC LOOP; do
    echo "=== Testing $pattern ==="
    echo "$pattern" | ./hang_test 2 &
    PID=$!
    sleep 0.3

    # Get the crash location
    sudo gdb -batch -p $PID -ex "bt 2" 2>&1 | grep "process_command"

    kill $PID 2>/dev/null
    wait $PID 2>/dev/null
done

# Output shows different line numbers but same function:
#   process_command at src/hang_test.c:23  (LOOPA)
#   process_command at src/hang_test.c:27  (LOOPB)
#   process_command at src/hang_test.c:32  (LOOPC)
#   process_command at src/hang_test.c:36  (LOOP)
```

**Identifying Algorithmic Hangs vs Infinite Loops**:

```bash
cd ~/crash_analysis_lab

# Algorithmic hang (O(n²) with usleep - gets very slow with large input)
time timeout 5s ./hang_test 1 $(python3 -c "print('A'*100)")
# Completes in ~1-2 seconds
# real    0m1.6s
# user    0m0.05s   <- Low CPU (usleep dominates)

time timeout 30s ./hang_test 1 $(python3 -c "print('A'*500)")
# Times out! 500 chars = 25x more iterations than 100 chars (O(n²))
# Would need ~40+ seconds to complete

# True infinite loop (never completes, high CPU)
echo "LOOP" | timeout 5s ./hang_test 2
# Always killed by timeout, prints "[*] Entering default loop..."

# Key differences when debugging:
# - Algorithmic: PC changes on each Ctrl+C, low-ish CPU if I/O bound
# - Infinite loop: PC stays at same instruction (jmp to itself), 100% CPU
# - I/O blocked: PC in read()/recv(), near-zero CPU
```

#### Algorithmic Complexity Attack Detection

```bash
cd ~/crash_analysis_lab

# Test O(n²) behavior with increasing input sizes
echo "Testing algorithmic complexity..."

for size in 100 200 400 800; do
    input=$(python3 -c "print('A'*$size)")
    echo -n "Size $size: "
    time timeout 30s ./hang_test 1 "$input" 2>/dev/null
done

# You'll see execution time grow quadratically:
# Size 100: ~1 second
# Size 200: ~6 seconds
# Size 400: ~24 seconds
# Size 800: timeout (would be >64 seconds)
```

### CASR Severity Classes

CASR classifies crashes into three main categories with 23 specific types:

**EXPLOITABLE (High Severity)**:

1. **SegFaultOnPc**: Instruction pointer controlled by attacker

   ```json
   "ShortDescription": "SegFaultOnPc"
   // PC/IP register contains attacker-controlled value
   ```

2. **ReturnAv**: Return address overwrite

   ```json
   "ShortDescription": "ReturnAv"
   // Return address corrupted, likely stack overflow
   ```

3. **BranchAv**: Branch target controlled

   ```json
   "ShortDescription": "BranchAv"
   // Indirect jump/call to attacker-controlled address
   ```

4. **CallAv**: Call instruction with controlled target

   ```json
   "ShortDescription": "CallAv"
   // Function pointer or vtable corruption
   ```

5. **DestAv**: Write-what-where primitive

   ```json
   "ShortDescription": "DestAv"
   // Can write to arbitrary address
   ```

6. **heap-buffer-overflow-write**: Heap write overflow
   ```json
   "ShortDescription": "heap-buffer-overflow-write"
   // Writing past heap allocation boundary
   ```

**PROBABLY_EXPLOITABLE (Medium Severity)**:

7. **SourceAv**: Read from controlled address

   ```json
   "ShortDescription": "SourceAv"
   // Information leak primitive
   ```

8. **BadInstruction**: Invalid opcode execution

   ```json
   "ShortDescription": "BadInstruction"
   // May indicate code corruption
   ```

9. **heap-use-after-free-write**: UAF write access

   ```json
   "ShortDescription": "heap-use-after-free-write"
   // Write to freed memory
   ```

10. **double-free**: Double free corruption

    ```json
    "ShortDescription": "double-free"
    // Heap metadata corruption
    ```

11. **stack-buffer-overflow**: Stack corruption

    ```json
    "ShortDescription": "stack-buffer-overflow"
    // Stack overflow (may be mitigated by canaries)
    ```

12. **heap-buffer-overflow**: Heap read overflow
    ```json
    "ShortDescription": "heap-buffer-overflow"
    // Reading past allocation (info leak)
    ```

**NOT_EXPLOITABLE (Low Severity)**:

13. **AbortSignal**: Intentional abort

    ```json
    "ShortDescription": "AbortSignal"
    // assert() or abort() triggered
    ```

14. **null-deref**: NULL pointer dereference

    ```json
    "ShortDescription": "null-deref"
    // Accessing NULL (usually DoS only)
    ```

15. **SafeFunctionCheck**: Security check triggered
    ```json
    "ShortDescription": "SafeFunctionCheck"
    // Stack canary, vtable guard, etc.
    ```

**Additional Severity Types**:

- **stack-use-after-return**: Stack address used after return
- **stack-use-after-scope**: Stack variable used after scope
- **heap-use-after-free**: UAF read
- **global-buffer-overflow**: Global array overflow
- **container-overflow**: STL container bounds violation
- **initialization-order-fiasco**: Static init race
- **alloc-dealloc-mismatch**: new/delete mismatch
- **signal**: Uncaught signal (SIGABRT, SIGFPE, etc.)

#### Example CASR Report

Here's an actual CASR report from analyzing a stack buffer overflow:

```json
{
  "Date": "2026-01-08T11:24:48.290204+00:00",
  "Uname": "Linux os 6.8.0-90-generic #91-Ubuntu SMP ...",
  "OS": "Ubuntu",
  "OSRelease": "24.04",
  "Architecture": "amd64",
  "ExecutablePath": "./vuln_asan",
  "ProcCmdline": "./vuln_asan 1 AAAAAAAAAA...(200 chars)",
  "CrashSeverity": {
    "Type": "EXPLOITABLE",
    "ShortDescription": "stack-buffer-overflow(write)",
    "Description": "Stack buffer overflow",
    "Explanation": "The target writes data past the end, or before the beginning, of the intended stack buffer."
  },
  "Stacktrace": [
    "    #0 0x555555602d73 in strcpy (/home/dev/crash_analysis_lab/vuln_asan+0xaed73)",
    "    #1 0x555555659c75 in stack_overflow /home/dev/crash_analysis_lab/src/vulnerable_suite.c:9:5",
    "    #2 0x555555659c75 in main /home/dev/crash_analysis_lab/src/vulnerable_suite.c:65:39",
    "    #3 0x7ffff7c2a1c9 in __libc_start_call_main csu/../sysdeps/nptl/libc_start_call_main.h:58:16",
    "    #4 0x7ffff7c2a28a in __libc_start_main csu/../csu/libc-start.c:360:3",
    "    #5 0x555555580344 in _start (/home/dev/crash_analysis_lab/vuln_asan+0x2c344)"
  ],
  "CrashLine": "/home/dev/crash_analysis_lab/src/vulnerable_suite.c:9:5",
  "Source": [
    "    5      // 1. Stack Buffer Overflow",
    "    6      void stack_overflow(char *input) {",
    "    7          char buffer[64];",
    "    8          printf(\"[*] Copying input to 64-byte buffer...\\n\");",
    "--->9          strcpy(buffer, input);  // No bounds check!",
    "    10         printf(\"[*] Buffer: %s\\n\", buffer);",
    "    11     }"
  ],
  "AsanReport": [
    "==234082==ERROR: AddressSanitizer: stack-buffer-overflow on address 0x7ffff5e00060 at pc 0x555555602d74 bp 0x7fffffffdf70 sp 0x7fffffffd728",
    "WRITE of size 201 at 0x7ffff5e00060 thread T0",
    "    #0 0x555555602d73 in strcpy ...",
    "    #1 0x555555659c75 in stack_overflow vulnerable_suite.c:9:5",
    "",
    "Address 0x7ffff5e00060 is located in stack of thread T0 at offset 96 in frame",
    "    #0 0x555555659a7f in main vulnerable_suite.c:60",
    "",
    "  This frame has 1 object(s):",
    "    [32, 96) 'buffer.i' (line 7) <== Memory access at offset 96 overflows this variable",
    "",
    "Shadow bytes around the buggy address:",
    "=>0x7ffff5e00000: f1 f1 f1 f1 00 00 00 00 00 00 00 00[f3]f3 f3 f3",
    "Shadow byte legend:",
    "  Stack left redzone:      f1",
    "  Stack right redzone:     f3",
    "  Addressable:             00",
    "SUMMARY: AddressSanitizer: stack-buffer-overflow in strcpy"
  ]
}
```

**Key Fields Explained**:

- **CrashSeverity.Type**: EXPLOITABLE / PROBABLY_EXPLOITABLE / NOT_EXPLOITABLE
- **CrashSeverity.ShortDescription**: Specific bug class (e.g., `stack-buffer-overflow(write)`)
- **Stacktrace**: Full call stack with source locations (when symbols available)
- **CrashLine**: Exact source file and line where crash occurred
- **Source**: Context lines around the crash (with `--->` marking the crash line)
- **AsanReport**: Complete ASAN output including shadow memory visualization

### Mitigation Context

When assessing exploitability, you must understand which mitigations are active. Modern systems have multiple layers of protection that affect whether a crash is weaponizable.

**Checking Mitigations on Linux**:

```bash
# Using checksec (from pwntools or standalone)
checksec --file=./target

# Output:
# RELRO:           Full RELRO
# Stack:           Canary found
# NX:              NX enabled
# PIE:             PIE enabled
# FORTIFY:         Enabled

# Check system-wide ASLR
cat /proc/sys/kernel/randomize_va_space
# 0 = disabled, 1 = conservative, 2 = full

# Check kernel protection features
cat /sys/devices/system/cpu/vulnerabilities/*
```

**Checking Mitigations on Windows**:

```bash
# Using Process Explorer or Task Manager → Details → Right-click columns
# Add: DEP, ASLR, CFG, CET Shadow Stack

# PowerShell check
Get-ProcessMitigation -Name target.exe

# WinDbg check
!dh -f target
# Look for: DYNAMIC_BASE, NX_COMPAT, GUARD_CF, CETCOMPAT
```

**Modern Mitigation Impact on Exploitability**:

| Mitigation           | What It Prevents                    | Bypass Complexity             | Deployment Status             |
| -------------------- | ----------------------------------- | ----------------------------- | ----------------------------- |
| **Stack Canaries**   | Stack buffer overflow → RIP control | Medium (info leak required)   | Universal                     |
| **NX/DEP**           | Execute shellcode on stack/heap     | Medium (ROP/JOP required)     | Universal                     |
| **ASLR/PIE**         | Hardcoded addresses in exploits     | Medium (info leak required)   | Universal                     |
| **RELRO**            | GOT overwrite                       | Full RELRO: High              | Common (Full in hardened)     |
| **CFG/CFI**          | Arbitrary indirect calls            | High (gadget constraints)     | Windows default, Linux opt-in |
| **CET Shadow Stack** | ROP attacks                         | Very High (hardware enforced) | Windows 11+, Chrome, Edge     |
| **CET IBT**          | JOP/COP attacks                     | Very High (hardware enforced) | Emerging (Linux 6.2+)         |
| **ARM PAC**          | Pointer corruption                  | High (key required)           | Apple Silicon, Android 12+    |
| **ARM BTI**          | Branch to arbitrary code            | High (landing pads required)  | ARMv8.5+, iOS/Android         |
| **ARM MTE**          | Spatial/temporal memory bugs        | High (tag bypass required)    | Pixel 8+, select ARM servers  |

**CET (Control-flow Enforcement Technology)**:

Intel CET is a game-changer for exploitability assessment. Available on 11th Gen+ Intel and AMD Zen 3+:

```bash
# Check if binary is CET-enabled
readelf -n target | grep -i shstk
# Or check for GNU_PROPERTY_X86_FEATURE_1_SHSTK

# In crash analysis, CET-enabled crashes with RIP control may be:
# - NOT EXPLOITABLE if CET shadow stack is enforced
# - Still exploitable via non-control-flow primitives (data-only attacks)
```

**ARM Pointer Authentication (PAC)**:

On Apple Silicon and ARMv8.3+ systems:

```bash
# Check for PAC in binary
otool -l binary | grep -A5 LC_BUILD_VERSION
# Look for: platform 6 (macOS with PAC)

# PAC-protected pointers have signatures in upper bits
# Crash analysis must account for PAC failures vs actual bugs
```

**Exploitability Assessment Update**:

When documenting crashes, always include mitigation context:

```markdown
## Exploitability Assessment

**Crash Type**: Stack Buffer Overflow (RIP control)
**Traditional Rating**: EXPLOITABLE

### Mitigation Analysis

- Stack Canary: Present (bypassed via info leak in CVE-XXXX)
- NX: Enabled (ROP required)
- ASLR: Enabled (info leak in same bug provides base)
- CET: NOT enabled (legacy binary)
- CFG: NOT enabled

**Adjusted Rating**: EXPLOITABLE (with caveats)
**Exploitation Complexity**: Medium
**Required Primitives**: Info leak (available), ROP chain

> [!NOTE]
> On CET-enabled systems, this would be NOT EXPLOITABLE
> via traditional ROP. Data-only exploitation would need assessment.
```

**Key Questions for Exploitability**:

1. Is CET/PAC enabled? If yes, ROP/JOP may be blocked
2. Is CFG/CFI present? Limits callable targets
3. Is the binary sandboxed? (Chrome, iOS apps)
4. What's the deployment context? (kernel, hypervisor, user-space)
5. Are there adjacent info leak primitives?
