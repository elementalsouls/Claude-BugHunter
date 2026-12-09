# offensive-windows-mitigations (continued - part 17)

1. **CFG is coarse-grained**: It checks "is the target ANY valid function entry?" — not
   "should THIS call site dispatch to THAT function." This means redirecting a function
   pointer to a different-but-valid function **bypasses CFG**. We proved this in Day 2
   Technique 3 and again in the vtable test above.
2. **CET completely blocks ROP**: Shadow stacks are hardware-enforced — any return address
   mismatch causes immediate termination. Unlike CFG, there is no "allowed" bypass case.
   CET eliminates return-oriented programming entirely on supported hardware.
3. **CFG exit code is 0x80000003**: `__fastfail` executes `int 0x29` which traps to the
   kernel. The process exit code is STATUS_BREAKPOINT (0x80000003), NOT 0xC0000409. The
   exception record contains the detailed fast-fail code (10 for CFG, 37 for CET).
4. **XFG improves CFG with type hashes**: XFG validates that the target function's
   signature matches what the call site expects. This closes the coarse-grained gap.
   However, XFG is OS-managed — there is no public `/guard:xfg` compiler flag.
5. **Data-only attacks bypass all CFI**: Since CFG/CET/XFG only protect control flow
   (function pointers and return addresses), attacks that corrupt data without changing
   code flow remain effective. Example: overwriting an `is_admin` flag or authentication
   token without touching any function pointer.
6. **Layered defense is essential**: CFG handles indirect calls, CET handles returns,
   XFG handles type confusion. No single mechanism covers everything.
7. **Win32k filtering removes massive attack surface**: Browser renderers that block
   win32k.sys syscalls eliminate 1200+ kernel attack surface functions.
8. **IBT (Indirect Branch Tracking)** requires `ENDBR64` at branch targets — backward
   compatible (it's a NOP on older CPUs), but provides forward-edge protection on CET
   hardware.
9. **Kernel shadow stacks** extend CET to ring 0 via VBS/HVCI — even kernel ROP chains
   are detected and cause bugcheck.

### Discussion Questions

1. **Why does CFG allow any valid function, not just compatible types?**

   > CFG uses a single bitmap with 1 bit per 16-byte slot. It only records which
   > addresses are valid function entries — not which functions are valid for a
   > particular call site. Per-call-site validation would require much more metadata
   > and runtime overhead. XFG addresses this with type hashes, but it's still not
   > deployed universally.

2. **How does CET shadow stack affect legitimate exception handling?**

   > Exception unwinding must update both the regular and shadow stacks. The OS
   > exception dispatcher uses `INCSSP` / `RSTORSSP` to adjust the shadow stack
   > during unwinding. `setjmp`/`longjmp` also save/restore shadow stack state.
   > This is handled transparently by the CRT — application code doesn't need changes.

3. **What attack surfaces remain even with CFG + CET + XFG?**

   > Data-only attacks: corrupt `is_admin` flags, authentication tokens, file paths,
   > SQL query strings, or configuration data — none of which involve function pointers
   > or return addresses. Also: JIT-compiled code (if ACG is not enabled), DLL injection
   > (if CIG is not enabled), and kernel attacks via drivers not covered by HVCI.

4. **Can CFI be perfect, or will bypasses always exist?**
   > Perfect CFI requires knowing the complete, precise set of valid targets for every
   > indirect call at every point in execution — essentially a complete program analysis.
   > This is undecidable in general (halting problem). In practice, we can get very close
   > with XFG + CET + ACG + CIG, but novel attack classes (data-only, confused deputies,
   > side channels) will always exist outside the CFI protection model.

## Day 4: Heap Protections and Memory Integrity

- **Goal**: Understand Windows heap security features and memory protection mechanisms.
- **Activities**:
  - _Reading_:
    - [Heap Security Features](https://learn.microsoft.com/en-us/windows/win32/memory/heap-functions)
    - [Microsoft Edge MemGC Internals](https://hitcon.org/2015/CMT/download/day2-h-r1.pdf)
  - _Online Resources_:
    - [Windows 10 Segment Heap Internals](https://www.blackhat.com/docs/us-16/materials/us-16-Yason-Windows-10-Segment-Heap-Internals.pdf)
    - [Windows 10 Nt Heap Exploitation](https://www.slideshare.net/slideshow/windows-10-nt-heap-exploitation-english-version/154467191)
  - _Tool Setup_:
    - WinDbg with heap extensions
    - Application Verifier
  - _Exercise_:
    - Observe heap metadata protections
    - Test heap isolation
    - Verify MemGC enforcement

### Deliverables

- **PageHeap Log**: WinDbg output showing immediate detection of heap overflow
- **AppVerifier Report**: Screenshot of AppVerifier catching the UAF
- **Analysis**: Brief explanation of how Segment Heap differs from NT Heap in mitigation checks

### Kernel Pool Hardening

Before covering user-mode heaps, understand that the kernel has its own pool allocator with significant hardening.

#### Kernel Pool Architecture

**Pool Types**:

Windows Kernel Pool Types

- NonPagedPool (Legacy):
  - Cannot be paged to disk
  - Used for DPC, ISR accessible data
  - DEPRECATED for new code
- NonPagedPoolNx (Windows 8+):
  - Non-paged, Non-executable
  - Default for ExAllocatePool2
  - DEP for kernel heap!
- PagedPool:
  - Can be paged to disk
  - Most kernel allocations
  - Non-executable by default
- NonPagedPoolSession / PagedPoolSession:
  - Per-session pools (win32k)
  - Isolated between sessions

**Pool Hardening Features**:

Windows Pool Protections:

- Pool Header Encoding
  - Metadata XORed with cookie
  - Corruption detected on free
  - Similar to user-mode heap encoding
- Safe Unlinking
  - Validates Flink/Blink pointers
  - Prevents classic unlink exploits
  - Introduced in Vista
- NonPagedPoolNx Default
  - Windows 8+ uses NX pools
  - Kernel shellcode harder to execute
  - Must reuse existing code (ROP)
- Pool Type Separation (Win 10 19H1+)
  - Different types in different regions
  - Prevents type confusion via pool spray
- Special Pool
  - Debug feature for detecting overflows
  - Guard pages around allocations
  - verifier /flags 0x1 /all
- Low Fragmentation Heap in Kernel
  - Segment heap concepts in kernel
  - Randomized allocation order
  - Harder to predict adjacency

**Why Kernel Pool Matters for Exploitation**:

Classic Kernel Pool Exploit:

- Trigger kernel UAF or overflow
- Spray pool with controlled objects
- Corrupt adjacent object's function pointer
- Trigger call to corrupted pointer
- Execute shellcode in NonPagedPool
- With Modern Protections:
  - UAF -> Pool type isolation complicates spraying
  - Overflow -> Safe unlinking detects corruption
  - Corruption -> Encoding detects tampering
  - Shellcode -> NonPagedPoolNx blocks execution
  - Must use data-only attacks or ROP

### Windows Heap Evolution

**Heap Managers**:

- Windows XP/Vista/7/8:
  - NT Heap (Front-End + Back-End)
  - Low Fragmentation Heap (LFH)
  - Lookaside Lists
- Windows 10+:
  - Segment Heap (new default for modern apps)
  - NT Heap (legacy compatibility)
  - Enhanced security features

**NT Heap Protections**:

1. **Safe Unlinking**:

   ```c
   // Validates chunk metadata before unlinking
   // Prevents classic unlink exploits

   if (chunk->flink->blink != chunk ||
       chunk->blink->flink != chunk) {
       // Corruption detected!
       RtlpHeapHandleError();
   }
   ```

2. **Heap Cookie**:

   ```c
   // Similar to stack cookie
   // Stored in heap metadata
   // Checked on free()

   _HEAP_ENTRY {
       WORD Size;
       WORD Flags;
       BYTE SmallTagIndex;
       BYTE Cookie;  // Random per-heap value
       ...
   };
   ```

3. **Encoded Metadata**:

   ```c
   // Heap headers are XORed with encoding key
   // Prevents direct metadata manipulation

   ULONG_PTR encoded_size = actual_size ^ heap->Encoding;
   entry->Size = encoded_size;
   ```

### Testing Heap Protections

**Heap Overflow Detection**:

```c
// heap_overflow.c
#include <windows.h>
#include <stdio.h>
#include <string.h>

int main() {
    HANDLE hHeap = GetProcessHeap();

    // Allocate two adjacent chunks
    char *chunk1 = (char*)HeapAlloc(hHeap, 0, 64);
    char *chunk2 = (char*)HeapAlloc(hHeap, 0, 64);

    printf("[*] Chunk1: %p (64 bytes)\n", chunk1);
    printf("[*] Chunk2: %p (64 bytes)\n", chunk2);
    printf("[*] Gap:    %lld bytes\n", (long long)((char*)chunk2 - (char*)chunk1));
    fflush(stdout);

    // Write valid data
    memcpy(chunk1, "Hello", 6);
    memcpy(chunk2, "World", 6);
    printf("[*] Before overflow: chunk2 = '%s'\n", chunk2);
    fflush(stdout);

    // Overflow: write 128 bytes into 64-byte chunk1
    // This corrupts chunk2's heap metadata (encoded headers)
    printf("[!] Overflowing chunk1 with 128 bytes of 'A'...\n");
    fflush(stdout);
    memset(chunk1, 'A', 128);  // Way beyond 64 bytes!

    // Try to free chunk2 — heap validates encoded metadata
    printf("[*] Attempting HeapFree(chunk2)...\n");
    fflush(stdout);
    HeapFree(hHeap, 0, chunk2);
    // Heap corruption detected -> process terminates

    printf("[-] Should not reach here\n");
    return 0;
}
```

**Compile and Test**:

```bash
# Save to C:\Windows_Mitigations_Lab\src\heap_overflow.c
cd C:\Windows_Mitigations_Lab
cl /Zi src\heap_overflow.c /Fe:bin\heap_overflow.exe /link /DEBUG

# Run normally — may or may not crash depending on heap layout
.\bin\heap_overflow.exe
# If adjacent: crash on HeapFree with STATUS_HEAP_CORRUPTION (0xC0000374)
# If not adjacent: corruption may go undetected!

# Enable Page Heap for GUARANTEED detection:
"C:\Program Files (x86)\Windows Kits\10\Debuggers\x64\gflags.exe" /p /enable bin\heap_overflow.exe /full
.\bin\heap_overflow.exe
# Now: immediate access violation when writing past chunk1's boundary
# Exit code: 0xC0000005 (STATUS_ACCESS_VIOLATION) — guard page hit

# Disable Page Heap when done:
"C:\Program Files (x86)\Windows Kits\10\Debuggers\x64\gflags.exe" /p /disable bin\heap_overflow.exe
```

**Viewing in WinDbg**:

```bash
windbg bin\heap_overflow.exe

# Enable Page Heap for detailed detection

# Run again
g

# Crash will provide detailed heap corruption info
!analyze -v
# Shows exactly which heap check failed
```

### Segment Heap

**What is Segment Heap?**:

- New heap allocator in Windows 10+
- Default for UWP and modern apps
- Enhanced security features
- Better performance for modern workloads

**Key Features**:

1. **Segment-based Allocation**:

   ```text
   Small allocations (<128KB): Use segments
   Large allocations: Direct VirtualAlloc

   Segments organized by size classes
   Reduces fragmentation
   ```

2. **Guard Pages**:

   ```text
   [Segment] [Guard Page] [Segment] [Guard Page]

   Guard pages detect:
   - Linear overflows between segments
   - Use-after-free (pages decommitted)
   ```

3. **Randomization**:
   ```text
   - Allocation order randomized
   - Metadata location randomized
   - Makes heap spraying harder
   ```

**Testing Segment Heap**:

```c
// segment_heap_test.c
#include <windows.h>
#include <stdio.h>

// Note: Segment Heap is enabled automatically for:
// - UWP apps
// - Apps with "SegmentHeap" in manifest
// - System processes on Windows 10 2004+

int main() {
    HANDLE hHeap;

    // Default heap creation - system decides based on app configuration
    // On modern Windows with proper manifest, this uses Segment Heap
    hHeap = HeapCreate(0, 0, 0);

    if (!hHeap) {
        printf("Failed to create segment heap\n");
        return 1;
    }

    printf("Segment heap created: %p\n", hHeap);

    // Allocate from segment heap
    for (int i = 0; i < 100; i++) {
        void *p = HeapAlloc(hHeap, 0, 64);
        printf("Allocation %d: %p\n", i, p);
    }

    HeapDestroy(hHeap);
    return 0;
}
```

**Compile and Run**:

```bash
# Save to src\segment_heap_test.c
cl /Zi src\segment_heap_test.c /Fe:bin\segment_heap_test.exe /link /DEBUG

# Run the test
.\bin\segment_heap_test.exe
```

**Expected Output**:

```text
Segment heap created: 0000019E62DD0000
Allocation 0: 0000019E62DD0860
Allocation 1: 0000019E62DD08B0
Allocation 2: 0000019E62DD0900
...
Allocation 16: 0000019E62DD0D60
Allocation 17: 0000019E62DD0750  <-- Randomization: address jumped backward!
Allocation 18: 0000019E62DD3770  <-- Randomization: large jump forward
Allocation 19: 0000019E62DD3900
...
Allocation 99: 0000019E62DD4F30
```

> [!NOTE]
> Notice how the allocation addresses jump around (e.g., from `...D60` to `...750` then `...3770`).
> Unlike the NT Heap which typically allocates sequentially, the Segment Heap randomizes
> allocation order within segments to make heap spraying and grooming significantly more difficult.

### MemGC (Memory Garbage Collector)

**What is MemGC?**:

- Temporal memory safety for C++
- Detects use-after-free at runtime
- Used in Microsoft Edge
- Delays memory reuse

**How MemGC Works**:

```c
// Without MemGC:
Object *obj = new Object();
delete obj;         // Memory freed
Object *obj2 = new Object();  // Reuses same memory!
// obj is now dangling pointer

// With MemGC:
Object *obj = new Object();
delete obj;         // Memory marked for reclamation
Object *obj2 = new Object();  // Gets DIFFERENT memory
// Later: GC reclaims obj's memory
// obj dangling pointer points to unmapped memory -> crash
```

**Key Concepts**:

- Delayed Freeing:
  - Free() doesn't immediately return memory
  - Memory held in quarantine
  - Reused only after delay
- Pointer Tracking:
  - Tracks all pointers to allocation
  - Prevents reuse while pointers exist
  - Use-after-free caught when dereferenced
- Scanning:
  - Periodically scans for unreachable allocations
  - Reclaims memory with no live pointers
  - Similar to garbage-collected languages

**Simulating MemGC Behavior**:

Since MemGC is specific to the Edge browser engine (Blink), we cannot directly use it in a standalone C++ application. However, we can **simulate** its strict memory safety guarantees (crashing on use-after-free) using **Page Heap**.
