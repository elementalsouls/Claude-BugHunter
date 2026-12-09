# offensive-crash-analysis (continued - part 8)

**Crash Types to Generate and Analyze (Linux)**:

1. `stack_overflow` - Run: `./vuln_no_protect 1 $(python3 -c "print('A'*200)")`
2. `heap_overflow` - Run: `./vuln_asan 2 $(python3 -c "print('A'*100)")`
3. `use_after_free` - Run: `./vuln_asan 3`
4. `double_free` - Run: `./vuln_asan 4`
5. `null_deref` - Run: `./vuln_no_protect 5 0`

**Crash Types to Generate and Analyze (Windows with TTD)**:

1. `stack_overflow` - Record with TTD: `vuln_win.exe 1 AAAA...(200+ chars)`
2. `heap_overflow` - Enable PageHeap first, then: `vuln_win.exe 2 AAAA...(100+ chars)`
3. `use_after_free` - Enable PageHeap first, then: `vuln_win.exe 3`
4. `double_free` - Run: `vuln_win.exe 4`
5. `null_deref` - Run: `vuln_win.exe 5 0`

**For Each Crash (WinDbg)**:

1. **Load and Get Overview**:

   ```bash
   # For dump files:
   windbg -z <dump_file>
   !analyze -v

   # For TTD traces:
   # File → Open trace file → Select .run file
   0:000> g              # Run to crash
   0:000> !analyze -v
   ```

2. **Examine Crash State**:

   ```bash
   0:000> k          # Call stack
   0:000> r          # Registers
   0:000> u @rip     # Current instruction
   0:000> dps @rsp L20  # Stack contents
   ```

3. **For TTD Traces - Find Root Cause**:

   ```bash
   0:000> !tt 0                    # Go to start
   0:000> dx @$cursession.TTD.Calls("ntdll!RtlFreeHeap")  # Find heap frees
   0:000> dx @$cursession.TTD.Memory(<addr>, <addr>+8, "w")  # Find writes
   ```

**For Each Crash (GDB/Linux)**:

1. **Load and Get Overview**:

   ```bash
   gdb ./vuln_no_protect core
   bt                    # Backtrace
   info registers        # Registers
   ```

2. **Examine Crash State**:

   ```bash
   x/10i $rip           # Disassemble at crash
   x/20gx $rsp          # Stack contents
   ```

**Classify Bug Type**:

- What register/memory caused crash?
- What operation was attempted?
- What's the root cause?

**Assess Exploitability**:

- Can attacker control crash address?
- Is value being written controllable?
- Are there mitigations active?

**Document Findings**:

```markdown
## Crash: stack_overflow

- **Type**: Stack Buffer Overflow
- **Location**: vulnerable_function+0x42
- **Cause**: strcpy without bounds checking
- **Controlled**: Return address, saved registers
- **Exploitability**: High (if DEP/ASLR bypassed)
```

**Success Criteria**:

- All 5 dumps analyzed
- Correct crash type identified for each
- Root cause understood
- Exploitability assessment provided
- Findings documented clearly

### Lab: PageHeap/AppVerifier for Windows

> [!IMPORTANT]
> PageHeap is the Windows equivalent of ASAN for heap bugs—it surrounds allocations with guard pages and tracks allocation/free stacks.

#### What PageHeap Does

PageHeap (part of Application Verifier / gflags) modifies the Windows heap to:

- Place each allocation on its own page boundary
- Add inaccessible guard pages after allocations
- Keep freed memory inaccessible (catches UAF immediately)
- Record allocation and free stack traces

```text
Normal Heap:                    PageHeap (Full):
┌──────────────────────┐       ┌──────────────────────┐
│ alloc1 │ alloc2 │ ...│       │ alloc1 │ GUARD PAGE  │
└──────────────────────┘       ├──────────────────────┤
                               │ alloc2 │ GUARD PAGE  │
Overflow goes undetected       └──────────────────────┘
                               Overflow hits guard → CRASH
```

#### Lab Setup

> [!TIP]
> You can also use `vuln_win.exe` from the "Building a Windows Vulnerable Test Suite" section earlier in Day 1.
> The dedicated `heap_vuln.c` below is simpler and focused specifically on heap bugs for this lab.

**1. Create Vulnerable Windows Program**:

```c
// c:\CrashAnalysisLab/src/heap_vuln.c - Compile with: cl /Zi src/heap_vuln.c
#include <windows.h>
#include <stdio.h>
#include <string.h>

void heap_overflow(char* input) {
    char* buf = (char*)HeapAlloc(GetProcessHeap(), 0, 32);
    printf("[*] Allocated 32 bytes at %p\n", buf);

    // OVERFLOW: strcpy has no bounds check
    strcpy(buf, input);
    printf("[*] Copied: %s\n", buf);

    HeapFree(GetProcessHeap(), 0, buf);
}

void use_after_free() {
    char* buf = (char*)HeapAlloc(GetProcessHeap(), 0, 64);
    printf("[*] Allocated at %p\n", buf);
    strcpy(buf, "Hello World");

    HeapFree(GetProcessHeap(), 0, buf);
    printf("[*] Freed\n");

    // UAF: Access after free
    printf("[*] UAF read: %s\n", buf);
    buf[0] = 'X';  // UAF write
}

int main(int argc, char** argv) {
    if (argc < 2) {
        printf("Usage: %s <1|2> [input]\n", argv[0]);
        printf("  1 <input> - Heap overflow\n");
        printf("  2         - Use-after-free\n");
        return 1;
    }

    switch(atoi(argv[1])) {
        case 1:
            if (argc < 3) return 1;
            heap_overflow(argv[2]);
            break;
        case 2:
            use_after_free();
            break;
    }

    printf("[*] Done\n");
    return 0;
}
```

**2. Compile the Test Program**:

```bash
cd c:\CrashAnalysisLab
# Open "x64 Native Tools Command Prompt for VS 2022"
cl /Zi /Od src/heap_vuln.c /link /DEBUG
```

#### Step-by-Step PageHeap Lab

**Step 1: Run WITHOUT PageHeap (observe the problem)**:

```bash
# Without PageHeap, many heap bugs don't crash immediately
heap_vuln.exe 1 "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
# May print "Done" without crashing - corruption went undetected!

heap_vuln.exe 2
# May print stale data without crashing - UAF went undetected!
```

**Step 2: Enable PageHeap**:

```bash
# Enable FULL page heap for target.exe
# Run as Administrator
"C:\Program Files (x86)\Windows Kits\10\Debuggers\x64\gflags.exe" /p /enable heap_vuln.exe /full

# Verify it's enabled
"C:\Program Files (x86)\Windows Kits\10\Debuggers\x64\gflags.exe" /p
# Should show: heap_vuln.exe: page heap enabled

# Alternative: Using Application Verifier GUI
#appverif.exe
# Add heap_vuln.exe → Check "Heaps" under "Basics"
```

**Step 3: Reproduce with PageHeap (crashes immediately)**:

```bash
# Now the overflow crashes immediately
heap_vuln.exe 1 "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"

# UAF also crashes immediately
heap_vuln.exe 2
```

**Step 4: Analyze in WinDbg**:

```bash
# Start WinDbg with the target executable
# File -> Open Executable -> heap_vuln.exe
# Then set arguments in the dialog:
# 1 "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
```

```bash
# In WinDbg, continue past loader breakpoints until crash:
0:000> g
# You may hit multiple breakpoints - keep pressing 'g' until you see:
# (xxxx.xxx): Access violation - code c0000005 (first chance)

# Example crash output:
# heap_vuln!__entry_from_strcat_in_strcpy+0x1f:
# 00007ff7`6a3e08b2 4889040a  mov qword ptr [rdx+rcx],rax ds:0000015b`52cf6ffc=???

# View the call stack - shows exact crash location:
0:000> kb
 # RetAddr           : Call Site
# 00 00007ff7`6a367295 : heap_vuln!__entry_from_strcat_in_strcpy+0x1f
# 01 00007ff7`6a367411 : heap_vuln!heap_overflow+0x45 [heap_vuln.c @ 11]  <-- strcpy line!
# 02 00007ff7`6a3677c8 : heap_vuln!main+0xa1 [heap_vuln.c @ 40]
# 03 (Inline Function) : heap_vuln!invoke_main+0x22
# 04 00007ffd`23dbe8d7 : heap_vuln!__scrt_common_main_seh+0x10c
# 05 00007ffd`24f6c53c : KERNEL32!BaseThreadInitThunk+0x17

# Check registers - reveals the overflow data:
0:000> r
# rax=4141414141414141   <-- "AAAAAAAA" being written (0x41 = 'A')
# rdx=0000015b52c86fe0   <-- Buffer base address
# rcx=000000000007001c   <-- Offset into buffer (way past 32 bytes!)
# rdx+rcx = target address in guard page

# Get detailed heap information for the buffer address:
# Use the address from r11 (guard page area) or the buffer start
0:000> !heap -p -a 0000015b52cf6fe0
    address 0000015b52cf6fe0 found in
    _DPH_HEAP_ROOT @ 15b529e1000
    in busy allocation (DPH_HEAP_BLOCK:  UserAddr      UserSize - VirtAddr      VirtSize)
                         15b529ea618:   15b52cf6fe0         20 - 15b52cf6000       2000
    # UserSize: 0x20 = 32 bytes (your HeapAlloc request)
    # VirtSize: 0x2000 = 8KB page allocated by PageHeap for protection

    # ALLOCATION STACK TRACE (shows where memory was allocated):
    00007ffd24f30727 ntdll!RtlDebugAllocateHeap+0x387
    00007ffd24f32f3a ntdll!RtlpAllocateHeap+0x246a
    00007ffd24efd0d1 ntdll!RtlpAllocateNTHeapInternal+0x3d1
    00007ffd24efcca4 ntdll!RtlAllocateHeap+0xad4
    00007ff76a367270 heap_vuln!heap_overflow+0x20 [heap_vuln.c @ 6]   <-- HeapAlloc call
    00007ff76a367411 heap_vuln!main+0xa1 [heap_vuln.c @ 40]
    00007ff76a3677c8 heap_vuln!__scrt_common_main_seh+0x10c

# Full automated analysis:
0:000> !analyze -v
# Shows: HEAP_CORRUPTION, faulting module, and root cause analysis
```

**For UAF (Use-After-Free) Analysis**:

```bash
# Run with UAF test case:
windbg heap_vuln.exe 2

0:000> g
# Keep pressing 'g' past loader breakpoints until crash:
# (xxxx.xxxx): Access violation - code c0000005 (first chance)
# heap_vuln!strnlen+0x84:  <-- Crash in printf trying to read freed string

# View call stack - shows UAF access path:
0:000> kb
0f heap_vuln!use_after_free+0x75 [heap_vuln.c @ 26]  <-- printf("%s", ptr) after free
10 heap_vuln!main+0xa9 [heap_vuln.c @ 43]

# Get heap info - NOTE: use !ext.heap on newer WinDbg versions
0:000> !ext.heap -p -a 0000022bc3fa6fc0
    address 0000022bc3fa6fc0 found in
    _DPH_HEAP_ROOT @ 22bc3c91000
    in free-ed allocation    <-- PageHeap knows this was FREED!

    # FREE STACK TRACE (shows where memory was freed):
    00007ffd24f6b2d3 ntdll!RtlDebugFreeHeap+0x37
    00007ffd24f0370c ntdll!RtlpFreeHeap+0x178c
    00007ffd24f59300 ntdll!RtlFreeHeap+0x620
    00007ff76a367328 heap_vuln!use_after_free+0x58 [heap_vuln.c @ 22]  <-- HeapFree call!
    00007ff76a367419 heap_vuln!main+0xa9 [heap_vuln.c @ 43]

# This tells you:
# 1. Memory WAS freed (line 22: HeapFree)
# 2. Then accessed (line 26: printf with freed ptr)
# 3. PageHeap protected the freed memory, causing immediate crash
```

**Step 5: Check Mitigations with PowerShell**:

```powershell
# Check mitigations for a running process
# First, run heap_vuln.exe under WinDbg (paused), then in another terminal:
Get-Process heap_vuln | Get-ProcessMitigation

# Example output for heap_vuln.exe:
ProcessName: heap_vuln
Source     : Running Process
Id         : 10468

DEP:
  Enable                : ON      # Can't execute code on stack/heap
  EmulateAtlThunks      : ON

ASLR:
  BottomUp              : ON      # Address randomization active
  HighEntropy           : ON      # 64-bit high entropy ASLR
  ForceRelocateImages   : OFF

CFG:
  Enable                : OFF     # Not compiled with /guard:cf

SEHOP:
  Enable                : ON      # SEH overwrite protection

# Key mitigations for exploitability assessment:
# - DEP ON = need ROP chain, can't just jump to shellcode
# - ASLR ON = need info leak to find gadgets/addresses
# - CFG OFF = indirect calls not protected (easier to exploit)
# - SEHOP ON = can't easily overwrite SEH handlers

# Check system-wide defaults:
Get-ProcessMitigation -System

# Check PE header mitigations in WinDbg:
0:000> !dh -f heap_vuln
#          8160 DLL characteristics
#                 High Entropy Virtual Addresses
#                 Dynamic base         <-- ASLR
#                 NX compatible        <-- DEP
```

**Step 6: Disable PageHeap After Analysis**:

```bash
# IMPORTANT: Always disable PageHeap after debugging!
# PageHeap has significant performance/memory overhead

# If you used gflags:
"C:\Program Files (x86)\Windows Kits\10\Debuggers\x64\gflags.exe" /p /disable heap_vuln.exe

# Verify it's disabled:
"C:\Program Files (x86)\Windows Kits\10\Debuggers\x64\gflags.exe" /p
# Should NOT show heap_vuln.exe in the list

# If you used Application Verifier (appverif.exe):
# 1. Open appverif.exe
# 2. Select heap_vuln.exe from the list
# 3. Uncheck all tests or click "Delete Application"
# 4. Click Save

# Alternative: Clear all gflags for the executable
"C:\Program Files (x86)\Windows Kits\10\Debuggers\x64\gflags.exe" /i heap_vuln.exe -ust -hpa
```

#### Lab Deliverables

1. **Screenshot**: gflags showing PageHeap enabled
2. **WinDbg log**: `!heap -p -a` output showing allocation stack
3. **Comparison**: Document behavior with/without PageHeap
4. **PowerShell output**: `Get-ProcessMitigation` results

### Key Takeaways

1. **WinDbg is essential**: Primary tool for Windows crash analysis
2. **Symbols are crucial**: Without symbols, analysis is much harder
3. **Crash patterns are recognizable**: Common patterns indicate specific bug types
4. **Context matters**: Same crash can have different exploitability based on mitigations
5. **Practice builds speed**: Analyzing many crashes makes patterns obvious
6. **Pattern recognition is essential**: Learn to recognize crash signatures without symbols
7. **Registers tell the story**: Systematic register analysis reveals control
8. **Scripts accelerate triage**: Automate repetitive analysis tasks
9. **TTD is powerful**: Time-travel debugging helps even without symbols
10. **Document methodology**: Structured reports help track analysis
11. **PageHeap is essential**: Windows heap bug detection requires it

### Discussion Questions

1. How do stack cookies change the exploitability of stack overflows?
2. What information can be gained from a crash even if it's not directly exploitable?
3. How does Page Heap help identify heap corruption root causes?
4. How does Time Travel Debugging (TTD) change your approach to finding where memory corruption originated, compared to traditional forward-only debugging?

## Day 2: AddressSanitizer and Memory Error Classification

- **Goal**: Use AddressSanitizer (ASAN) to detect and classify memory errors with detailed diagnostics.
- **Activities**:
  - _Reading_:
    - [AddressSanitizer Algorithm](https://github.com/google/sanitizers/wiki/AddressSanitizerAlgorithm)
    - [AddressSanitizer Memory Error Types](https://clang.llvm.org/docs/AddressSanitizer.html)
  - _Online Resources_:
    - [LLVM Sanitizer Documentation](https://clang.llvm.org/docs/index.html)
    - [Google Sanitizers Wiki](https://github.com/google/sanitizers/wiki)
  - _Tool Setup_:
    - Clang compiler with ASAN support
    - Visual Studio 2022+ (for Windows ASAN)
  - _Exercise_:
    - Compile test programs with ASAN
    - Trigger and classify 10 different memory error types

### Understanding AddressSanitizer
