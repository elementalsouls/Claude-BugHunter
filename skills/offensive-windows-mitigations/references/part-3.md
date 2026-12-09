# offensive-windows-mitigations (continued - part 3)

| Mitigation    | Enable Via                          | Works In Any VM |
| ------------- | ----------------------------------- | --------------- |
| DEP           | `/NXCOMPAT` (linker) or system-wide | Yes             |
| ASLR          | `/DYNAMICBASE` (linker)             | Yes             |
| High Entropy  | `/HIGHENTROPYVA` (linker)           | Yes             |
| Stack Cookies | `/GS` (compiler, default)           | Yes             |
| CFG           | `/guard:cf` (compiler+linker)       | Yes             |
| XFG           | OS-level (via `/guard:cf` metadata) | Yes             |
| SEHOP         | System default (x86)                | Yes             |
| SafeSEH       | `/SAFESEH` (x86 only)               | Yes             |

**Track A Setup** (works everywhere):

```bash
# Compile a fully-protected binary (Track A mitigations) using the standardized suite
cl /GS /guard:cf /D_CRT_SECURE_NO_WARNINGS src\vulnerable_suite_win_mitigated.c /Fe:bin\full_protect_test.exe /link /NXCOMPAT /DYNAMICBASE /HIGHENTROPYVA /guard:cf

# Verify all protections:
dumpbin /headers /loadconfig bin\full_protect_test.exe | findstr "NX Dynamic High Guard"
# Expected: NX compatible, Dynamic base, High Entropy, Guard CF instrumented

# Test: all Week 5 exploits should fail against this binary
python exploits\week5_aslr_test.py full_protect_test.exe   # Fails: /GS catches overflow first!
python exploits\week5_gs_test.py full_protect_test.exe     # Fails: /GS detects cookie corruption
python exploits\week5_cfg_test.py full_protect_test.exe    # Fails: CFG blocks bad call targets
```

**Test Results:**

```bash
c:\Windows_Mitigations_Lab>python exploits\week5_aslr_test.py full_protect_test.exe
#[*] Target: full_protect_test.exe
#[*] Stack leak:  0xf2801efca0           <- ASLR randomized
#[*] Process exited with code: 0xc0000409
#[-] /GS cookie triggered - exploit FAILED

c:\Windows_Mitigations_Lab>python exploits\week5_gs_test.py full_protect_test.exe
#[*] Sending 150 bytes to overflow 64-byte buffer
#[*] Process exited with code: 0xc0000409
#[+] Stack buffer overrun detected! (/GS protection triggered)

c:\Windows_Mitigations_Lab>python exploits\week5_cfg_test.py full_protect_test.exe
#[*] Attempting to redirect function pointer to: 0xdeadbeefcafe
#[*] Process exited with code: 0x80000003
#[+] CFG validation failed! Call to 0xdeadbeefcafe blocked
```

| Exploit              | Attack Vector    | Stopped By                     | Exit Code    |
| -------------------- | ---------------- | ------------------------------ | ------------ |
| `week5_aslr_test.py` | ROP chain        | /GS (overflow corrupts cookie) | `0xc0000409` |
| `week5_gs_test.py`   | Stack overflow   | /GS (cookie check)             | `0xc0000409` |
| `week5_cfg_test.py`  | Function pointer | CFG (bitmap check)             | `0x80000003` |

> [!NOTE]
> **Defense in Depth**: The ROP exploit was stopped by /GS, not ASLR! The stack overflow
> corrupted the cookie before the corrupted return address was ever used. Multiple
> mitigations provide overlapping protection.

### Graduated Exercise Checklist

Before proceeding to Day 1's detailed content, complete these exercises:

- [ ] **Exercise G1**: DEP blocks shellcode execution
  - Run: `bin\dep_test.exe dep` -> Should crash with `0xc0000005` (execute violation)
- [ ] **Exercise G2**: ASLR breaks hardcoded ROP gadget addresses
  - Run: `python exploits\week5_aslr_test.py aslr_test.exe` -> Should fail with `0xc0000005`
  - Compare: `python exploits\check_aslr.py dep_test.exe` vs `python exploits\check_aslr.py aslr_test.exe`
- [ ] **Exercise G3**: /GS detects stack cookie corruption
  - Run: `python exploits\week5_gs_test.py gs_test.exe` -> Should fail with `0xc0000409`
  - Compare: `python exploits\week5_gs_test.py no_gs_test.exe` -> Should crash with `0xc0000005`
- [ ] **Exercise G4**: CFG blocks indirect calls to invalid targets
  - Run: `python exploits\week5_cfg_test.py cfg_test.exe` -> Should fail with `0x80000003` (NOT `0xc0000409`!)
  - Compare: `python exploits\week5_cfg_test.py no_cfg_test.exe` -> Should crash with `0xc0000005`
  - Note: CFG uses `__fastfail(10)` -> `int 0x29` -> exit code `0x80000003`, different from /GS!
- [ ] **Exercise G5**: Full protection blocks ALL exploit attempts
  - Run all three exploits against `full_protect_test.exe`
  - /GS exploits -> `0xc0000409`, CFG exploit -> `0x80000003` (different mitigations, different exit codes!)

**Completion Criteria**: You should be able to explain exactly why each of your Week 5 exploits fails against each mitigation level, and identify which mitigation caught the exploit by its exit code.

### Mitigation Interaction Matrix

| If Attacker Has...        | DEP Blocks | ASLR Blocks  | /GS Blocks | CFG Blocks |
| ------------------------- | ---------- | ------------ | ---------- | ---------- |
| Shellcode on stack        | +          | -            | -          | -          |
| Shellcode on heap         | +          | -            | -          | -          |
| Known libc address        | -          | +            | -          | -          |
| Stack overflow            | -          | -            | +          | -          |
| Heap overflow -> func ptr | -          | -            | -          | +          |
| ROP chain                 | -          | Partial      | -          | -          |
| Info leak                 | -          | Defeats ASLR | -          | -          |

### Crash Signature to Mitigation Mapping

**Bridge to Week 4 (Crash Analysis)**: When analyzing crashes, these signatures indicate which mitigation caused termination:

| Mitigation       | Process Exit Code | WinDbg Exception Code           | Key Indicators                                 | WinDbg Analysis                               | **Bypass in Week 8**                        |
| ---------------- | ----------------- | ------------------------------- | ---------------------------------------------- | --------------------------------------------- | ------------------------------------------- |
| **DEP**          | `0xC0000005`      | `0xC0000005` (Access Violation) | `EXCEPTION_PARAMETER1 = 8` (execute violation) | `!analyze -v` shows "DEP violation"           | **Task X: Userland Data-Only Attack**       |
| **/GS (Cookie)** | `0xC0000409`      | `0xC0000409` (subcode 2)        | Fast fail, process terminates immediately      | Bucket: `OVERRUN_STACK_BUFFER_*`              | **Day 3: Stack Cookie Bypass**              |
| **CFG**          | `0x80000003`      | `0xC0000409` (subcode 10)       | `FAST_FAIL_GUARD_ICALL_CHECK_FAILURE`          | Bucket: `FAIL_FAST_GUARD_ICALL_CHECK_FAILURE` | **Task X: Userland Data-Only Attack**       |
| **CET Shadow**   | `0x80000003`      | `0xC0000407`                    | `STATUS_CONTROL_STACK_VIOLATION`               | Shadow stack mismatch detected                | _Advanced: Data-Only or Race Conditions_    |
| **Heap Cookie**  | `0xC0000374`      | `0xC0000374` (Heap Corruption)  | Detected on HeapFree/HeapAlloc                 | `!heap -p -a <addr>` shows corruption         | **Day 5: Heap Exploitation (Safe-Linking)** |

> [!WARNING]
> **Exit Code vs Exception Code**: Python's `process.returncode`, `%ERRORLEVEL%`, and `echo $LASTEXITCODE`
> show the **process exit code**. WinDbg's `.exr -1` and `!analyze -v` show the **exception code**.
> CFG and CET both call `__fastfail()` which executes `int 0x29` -> process exits with `0x80000003`
> (STATUS_BREAKPOINT), but the exception record INSIDE WinDbg preserves the original status.

**Quick WinDbg Triage**:

```bash
# After crash, identify mitigation:
!analyze -v

# Check exception parameters for DEP:
.exr -1
# Parameter1: 0 = read, 1 = write, 8 = DEP (execute)

# For fast fail codes:
# Look in exception record for subcode
# 10 = CFG, 37 = CET shadow stack, etc.
```

### The "Mitigation Failure Card"

In previous weeks, you created "Crash Cards". In Week 6, you must complete a **Mitigation Failure Card** for every blocked exploit.

> **MITIGATION FAILURE CARD**
>
> **Exploit Attempted**: Stack Overflow (150 bytes into 64-byte buffer)
> **Target Binary**: `bin\gs_test.exe`
> **Crash Symptom**: Process terminated immediately, no shellcode execution
> **Exception Code**: `0xC0000409` (STATUS_STACK_BUFFER_OVERRUN)
> **Failure Subcode/Param**: Stack Cookie corruption detected
> **WinDbg Bucket**: `FAIL_FAST_STACK_BUFFER_OVERRUN`
> **Why it Failed**: The stack cookie (placed between buffer and return address) was corrupted by the overflow. `__security_check_cookie()` detected the mismatch and called `__fastfail()`.
> **Potential Bypass**: Info leak to read cookie value, then include correct cookie in payload. Or target a function without /GS protection.

### Data-Only Attack Mitigation Evasion

| Attack Type               | DEP Blocks | ASLR Blocks  | /GS Blocks | CFG Blocks |
| ------------------------- | ---------- | ------------ | ---------- | ---------- |
| Shellcode on stack        | +          | -            | -          | -          |
| Shellcode on heap         | +          | -            | -          | -          |
| Known libc address        | -          | +            | -          | -          |
| Stack overflow            | -          | -            | +          | -          |
| Heap overflow -> func ptr | -          | -            | -          | +          |
| ROP chain                 | -          | Partial      | -          | -          |
| Info leak                 | -          | Defeats ASLR | -          | -          |
| Data-Only Attack          | -          | -            | -          | -          |

**Why This Matters**: In real-world analysis, you often start with a crash dump. Knowing these signatures lets you immediately identify:

1. Whether exploitation was attempted
2. Which mitigation stopped it
3. What the attacker was trying to do

### Data Execution Prevention (DEP) / NX bit

**What is DEP?**:

- Marks memory pages as non-executable
- Prevents code execution on stack and heap
- Also called NX (No eXecute) on Linux, W^X elsewhere

**How DEP Works**:

```text
Without DEP:
Memory Page: Read + Write + Execute (RWX)
- Stack: RWX
- Heap: RWX
- Data: RWX
-> Shellcode anywhere can execute

With DEP:
Memory Page: Read + Write OR Execute (never both)
- Stack: RW (no execute)
- Heap: RW (no execute)
- .text section: RX (read + execute only)
- Data section: RW (no execute)
-> Shellcode on stack/heap cannot execute
```

**DEP Policies**:

```bash
# Run in powershell
switch ((Get-CimInstance Win32_OperatingSystem).DataExecutionPrevention_SupportPolicy) {
  0 { 'AlwaysOff' }
  1 { 'AlwaysOn' }
  2 { 'OptIn' }
  3 { 'OptOut' }
  default { 'Unknown' }
}
# Example output: OptIn
```

#### Deep Dive: DEP at the Hardware Level

**The NX Bit in Page Table Entries**:

Understanding DEP requires understanding how the CPU enforces it through page tables.

```text
x64 Page Table Entry (PTE) Structure:
┌────────────────────────────────────────────────────────────┐
│ 63│62-52│51-M│M-12│11-9│ 8 │ 7 │ 6 │ 5 │ 4 │ 3 │ 2 │ 1 │ 0 │
├───┼─────┼────┼────┼────┼───┼───┼───┼───┼───┼───┼───┼───┼───┤
│NX │Avail│Rsv │PFN │Avl │G  │PAT│D  │A  │PCD│PWT│U/S│R/W│P  │
└───┴─────┴────┴────┴────┴───┴───┴───┴───┴───┴───┴───┴───┴───┘

Key Bits:
- Bit 63 (NX): No-Execute bit
  - 0 = Page is executable
  - 1 = Page is NOT executable (DEP enforced)
- Bit 0 (P): Present bit
- Bit 1 (R/W): Read/Write permission
- Bit 2 (U/S): User/Supervisor (ring 3/ring 0)

DEP Enforcement:
1. CPU fetches instruction
2. MMU translates virtual -> physical address
3. MMU reads PTE for that page
4. If NX bit is SET and page is in data segment:
   -> #PF (Page Fault) with specific error code
   -> Windows converts to STATUS_ACCESS_VIOLATION
```

**Page Protection Constants**:

```c
// Windows memory protection constants (memoryapi.h)
#define PAGE_NOACCESS           0x01
#define PAGE_READONLY           0x02
#define PAGE_READWRITE          0x04
#define PAGE_WRITECOPY          0x08
#define PAGE_EXECUTE            0x10    // Rarely used alone
#define PAGE_EXECUTE_READ       0x20    // Code sections
#define PAGE_EXECUTE_READWRITE  0x40    // JIT, dangerous
#define PAGE_EXECUTE_WRITECOPY  0x80

// Relationship to NX bit:
// PAGE_READWRITE         -> NX bit SET (non-executable)
// PAGE_EXECUTE_READ      -> NX bit CLEAR (executable)
// PAGE_EXECUTE_READWRITE -> NX bit CLEAR (JIT requirement)
```

**WinDbg Lab: Examining Page Protections**:

```bash
# Step 1: Attach to a process
# start notepad, run windbg and attach to it

# Step 2: View all memory regions with protections
!address

# Sample output (truncated - full output shows all loaded modules):
#          BaseAddress      EndAddress+1        RegionSize     Type       State                 Protect             Usage
# --------------------------------------------------------------------------------------------------------------------------
# +        0`7ffe0000        0`7ffe1000        0`00001000 MEM_PRIVATE MEM_COMMIT  PAGE_READONLY                      Other      [User Shared Data]
# +       c1`902f9000       c1`90300000        0`00007000 MEM_PRIVATE MEM_COMMIT  PAGE_READWRITE                     Stack      [~0; 11f0.2bcc]
# +     7ff7`966d0000     7ff7`966d1000        0`00001000 MEM_IMAGE   MEM_COMMIT  PAGE_READONLY                      Image      [Notepad.exe]
# +     7ff7`966d1000     7ff7`96876000        0`001a5000 MEM_IMAGE   MEM_COMMIT  PAGE_EXECUTE_READ                  Image      [Notepad.exe]
#                                                                                 ↑ Code section     ↑ Stack - no execute
```

**Step 3: Examine Specific Memory Regions**

Test these addresses to understand DEP protection:

```bash
# Stack memory (where buffer overflows occur)
0:004> !vprot c1`902f9000
BaseAddress:       000000c1902f9000
AllocationBase:    000000c190200000
AllocationProtect: 00000004  PAGE_READWRITE
RegionSize:        0000000000007000
State:             00001000  MEM_COMMIT
Protect:           00000004  PAGE_READWRITE    # ← NO EXECUTE - DEP protected!
Type:              00020000  MEM_PRIVATE

# Executable code section (.text)
0:004> !vprot 7ff7`966d1000
BaseAddress:       00007ff7966d1000
AllocationBase:    00007ff7966d0000
AllocationProtect: 00000080  PAGE_EXECUTE_WRITECOPY
RegionSize:        00000000001a5000
State:             00001000  MEM_COMMIT
Protect:           00000020  PAGE_EXECUTE_READ  # ← Executable but NOT writable
Type:              01000000  MEM_IMAGE

# Heap memory
0:004> !vprot 283`f5000000
BaseAddress:       00000283f5000000
AllocationBase:    00000283f5000000
AllocationProtect: 00000004  PAGE_READWRITE
RegionSize:        0000000000002000
State:             00001000  MEM_COMMIT
Protect:           00000004  PAGE_READWRITE    # ← NO EXECUTE - DEP protected!
Type:              00020000  MEM_PRIVATE
```

**Step 4: Check Current Stack Pointer**

```bash
# Get current stack pointer
0:004> r rsp
rsp=000000c1906ffcb8

# Verify it's in non-executable memory
0:004> !vprot 000000c1906ffcb8
BaseAddress:       000000c1906ff000
AllocationBase:    000000c190600000
AllocationProtect: 00000004  PAGE_READWRITE
RegionSize:        0000000000001000
State:             00001000  MEM_COMMIT
Protect:           00000004  PAGE_READWRITE    # ← Stack is NEVER executable
Type:              00020000  MEM_PRIVATE
```

**Summary Table - W^X (Write XOR Execute) in Action:**

| Region           | Address Example | Writable | Executable | Attack Vector?        |
| ---------------- | --------------- | :------: | :--------: | --------------------- |
| Stack            | `c1`902f9000`   |    +     |     -      | ROP gadgets only      |
| Code (.text)     | `7ff7`966d1000` |    -     |     +      | Source of ROP gadgets |
| PE Header        | `7ff7`966d0000` |    -     |     -      | None                  |
| Heap             | `283`f5000000`  |    +     |     -      | Data-only attacks     |
| User Shared Data | `7ffe0000`      |    -     |     -      | Info leak source      |

> [!IMPORTANT]
> **DEP Takeaway**: No memory region is both Writable AND Executable simultaneously.
> This is why classic shellcode injection fails and attackers must use ROP chains.

**Why Some Processes Need Executable Data**:

```text
Legitimate uses of PAGE_EXECUTE_READWRITE:
1. JIT Compilers (JavaScript V8, .NET CLR, Java HotSpot)
   - Generate code at runtime
   - Must write then execute

2. Self-modifying code (rare, legacy)

3. Packers/Protectors (unpack code into memory)

Modern JIT approach (W^X compliant):
1. Allocate PAGE_READWRITE
2. Write generated code
3. VirtualProtect -> PAGE_EXECUTE_READ
4. Execute
5. Never have RWX simultaneously

Browser sandboxes enforce this strictly:
- Chrome: renderer processes cannot create RWX memory
- ACG (Arbitrary Code Guard) blocks VirtualProtect to +X
```

**Per-Process DEP Configuration**:

```bash
# View DEP settings
Get-ProcessMitigation -System

# View for specific process
Get-Process notepad -ErrorAction SilentlyContinue | ForEach-Object { Get-ProcessMitigation -Id $_.Id }

# Set DEP for program
Set-ProcessMitigation -Name myapp.exe -Enable DEP, SEHOP
```

#### Testing DEP

**Testing DEP with the Unified Suite**:

We use the `vulnerable_suite_win_mitigated.c` from the start of this lab (see Line ~450). The suite's **Option 1 (Stack Overflow)** triggers the `vuln_stack()` function which attempts to execute shellcode placed on the stack—DEP should block this.

**Compile WITHOUT DEP** (for comparison):

```bash
# x64 Native Tools Command Prompt
cd C:\Windows_Mitigations_Lab

# Build WITHOUT DEP (NXCOMPAT:NO) - shellcode MAY execute
cl /GS- /D_CRT_SECURE_NO_WARNINGS src\vulnerable_suite_win_mitigated.c /Fe:bin\dep_test_disabled.exe /link /NXCOMPAT:NO /DYNAMICBASE:NO /FIXED

# Verify DEP is disabled:
dumpbin /headers bin\dep_test_disabled.exe | findstr "NX"
# Should NOT show "NX compatible"

# Run and select Option 1 (Stack Overflow)
.\bin\dep_test_disabled.exe stack
# Enter long input to trigger overflow - may crash differently without DEP
```

**Compile WITH DEP** (default, recommended):

```bash
# Build WITH DEP enabled (NXCOMPAT) but WITHOUT ASLR (to isolate DEP testing)
cl /GS- /D_CRT_SECURE_NO_WARNINGS src\vulnerable_suite_win_mitigated.c /Fe:bin\dep_test.exe /link /NXCOMPAT /DYNAMICBASE:NO /FIXED

# Verify DEP is enabled:
dumpbin /headers bin\dep_test.exe | findstr "NX"
# Should show: "NX compatible"

# Run and select Option 1 (Stack Overflow)
.\bin\dep_test.exe stack
# When prompted, enter 100+ 'A' characters to overflow the buffer
# DEP will block execution of any shellcode on the stack
```

**Verify DEP in WinDbg**:
