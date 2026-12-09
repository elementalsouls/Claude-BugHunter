# offensive-crash-analysis (continued - part 11)

1. **TSAN report** showing the detected race
2. **valgrind helgrind** command that reproduces the crash
3. **Interleaving description**: Which thread did what, in what order
4. **Root cause**: One paragraph explaining the bug

**Success Criteria**:

- Can detect race with TSAN
- Can reproduce race with valgrind
- Can explain the thread interleaving that causes the bug
- Understand why normal runs often don't crash

### UndefinedBehaviorSanitizer (UBSAN): Catching Undefined Behavior

**What UBSAN Detects**:

- Integer overflow (signed)
- Division by zero
- Null pointer dereference
- Misaligned pointer access
- Array bounds violations (with bounds checking)
- Type confusion (via vptr checks)
- Shifts by invalid amounts

**Example UBSAN Detection**:

```c
// ~/crash_analysis_lab/src/ubsan.c
#include <stdio.h>
#include <limits.h>

int main() {
    int x = INT_MAX;
    x++;  // Signed integer overflow
    printf("x = %d\n", x);

    int y = 5;
    int z = y / 0;  // Division by zero

    return 0;
}
```

**Compilation**:

```bash
# Compile with UBSAN (all checks)
clang -fsanitize=undefined -g -O0 -fno-omit-frame-pointer src/ubsan.c -o ubsan

# Compile with specific checks
clang -fsanitize=signed-integer-overflow,bounds -g -O0 -fno-omit-frame-pointer src/ubsan.c -o ubsan1

# Abort on first error (no recovery)
clang -fsanitize=undefined -fno-sanitize-recover=undefined -g -O0 -fno-omit-frame-pointer src/ubsan.c -o ubsan2
```

**Compiler Warning** (at compile time):

```text
src/ubsan.c:11:15: warning: division by zero is undefined [-Wdivision-by-zero]
   11 |     int z = y / 0;  // Division by zero
      |               ^ ~
1 warning generated.
```

**UBSAN Runtime Report**:

```bash
# Run with halt_on_error=0 to see all errors (otherwise aborts on first)
$ UBSAN_OPTIONS=halt_on_error=0 ./ubsan
```

```text
src/ubsan.c:7:6: runtime error: signed integer overflow: 2147483647 + 1 cannot be represented in type 'int'
SUMMARY: UndefinedBehaviorSanitizer: undefined-behavior src/ubsan.c:7:6
x = -2147483648
src/ubsan.c:11:15: runtime error: division by zero
SUMMARY: UndefinedBehaviorSanitizer: undefined-behavior src/ubsan.c:11:15
UndefinedBehaviorSanitizer:DEADLYSIGNAL
==1189==ERROR: UndefinedBehaviorSanitizer: FPE on unknown address 0x5555b6f99873 (pc 0x5555b6f99873 bp 0x7ffe6cee6130 sp 0x7ffe6cee6110 T1189)
    #0 0x5555b6f99873 in main /home/dev/crash_analysis_lab/src/ubsan.c:11:15
    #1 0x73ccf2e2a1c9 in __libc_start_call_main csu/../sysdeps/nptl/libc_start_call_main.h:58:16
    #2 0x73ccf2e2a28a in __libc_start_main csu/../csu/libc-start.c:360:3
    #3 0x5555b6f6f3e4 in _start (/home/dev/crash_analysis_lab/ubsan+0x53e4)
UndefinedBehaviorSanitizer can not provide additional info.
SUMMARY: UndefinedBehaviorSanitizer: FPE /home/dev/crash_analysis_lab/src/ubsan.c:11:15 in main
==1189==ABORTING
```

**Key Observations**:

- **Integer overflow** (line 7): Detected and recoverable — execution continues, showing wrapped value `-2147483648`
- **Division by zero** (line 11): Detected but fatal — CPU raises `SIGFPE` (Floating Point Exception), program aborts regardless of `halt_on_error` setting
- Without `halt_on_error=0`, UBSAN aborts on the first error (integer overflow)

**When to Use UBSAN**:

- Integer overflow vulnerabilities
- Arithmetic bugs in parsers
- Type confusion detection
- Undefined behavior that doesn't crash immediately
- Hardening development builds

### Sanitizer Combinations

**Compatible Combinations**:

```bash
cd ~/crash_analysis_lab

# ASAN + UBSAN (Recommended for general fuzzing)
clang -fsanitize=address,undefined -g -O0 -fno-omit-frame-pointer -D_FORTIFY_SOURCE=0 src/ubsan.c -o asan_ubsan

# ASAN + UBSAN + leak detection
clang -fsanitize=address,undefined -g -O0 -fno-omit-frame-pointer -D_FORTIFY_SOURCE=0 src/ubsan.c -o asan_ubsan_leak
export ASAN_OPTIONS=detect_leaks=1

# MSAN + UBSAN (for uninitialized memory + undefined behavior)
# Note: MSAN requires instrumented libc++, use clang++ with -stdlib=libc++
clang++-19 -fsanitize=memory,undefined -stdlib=libc++ -fPIE -pie -g -O0 -fno-omit-frame-pointer src/ubsan.c -o msan_ubsan
```

**Running Combined Sanitizers**:

```bash
# ASAN + UBSAN catches both memory errors and undefined behavior
$ UBSAN_OPTIONS=halt_on_error=0 ./asan_ubsan
src/ubsan.c:7:6: runtime error: signed integer overflow: 2147483647 + 1 cannot be represented in type 'int'
SUMMARY: UndefinedBehaviorSanitizer: undefined-behavior src/ubsan.c:7:6
x = -2147483648
src/ubsan.c:11:15: runtime error: division by zero
SUMMARY: UndefinedBehaviorSanitizer: undefined-behavior src/ubsan.c:11:15
UndefinedBehaviorSanitizer:DEADLYSIGNAL
...
```

**Incompatible Combinations** (Cannot Use Together):

| Combination | Reason                                          |
| ----------- | ----------------------------------------------- |
| ASAN + MSAN | Both use shadow memory with conflicting layouts |
| ASAN + TSAN | Conflicting instrumentation and memory tracking |
| MSAN + TSAN | Conflicting instrumentation                     |

**Combination Best Practices**:

1. **Default Fuzzing Setup**: ASAN + UBSAN
   - Catches most memory corruption + arithmetic errors
   - Good performance trade-off (~2x slowdown)
   - Use: `clang -fsanitize=address,undefined ...`

2. **Dedicated MSAN Run**: Separate build with MSAN + UBSAN
   - Run periodically to catch uninitialized memory
   - Requires instrumented libc++ (`clang++ -stdlib=libc++`)
   - Cannot combine with ASAN

3. **Dedicated TSAN Run**: For multithreaded targets
   - Run separate TSAN build (cannot combine with ASAN/MSAN)
   - Higher overhead (~5-15x slowdown)
   - Use: `gcc -fsanitize=thread -lpthread ...`

### Performance Comparison

| Sanitizer      | CPU Overhead | Memory Overhead | Use Case                                   |
| -------------- | ------------ | --------------- | ------------------------------------------ |
| **ASAN**       | ~2x          | 2-3x            | Spatial memory safety (overflow, UAF)      |
| **MSAN**       | ~3x          | 2-3x            | Uninitialized memory reads                 |
| **TSAN**       | 5-15x        | 5-10x           | Data races in multithreaded code           |
| **UBSAN**      | ~1.2x        | Minimal         | Undefined behavior (overflow, div-by-zero) |
| **ASAN+UBSAN** | ~2.2x        | 2-3x            | Combined memory + arithmetic bugs          |

**Performance Notes**:

- ASAN overhead is predictable and acceptable for fuzzing
- TSAN overhead makes it impractical for long fuzzing campaigns
- UBSAN adds minimal overhead—almost always worth enabling
- MSAN requires instrumented standard library for full effectiveness

### Advanced Sanitizers (Brief Overview)

Several newer sanitizer technologies address ASAN's limitations. These are covered in depth in later weeks but are important to know about for crash analysis:

**HWASan (Hardware-assisted AddressSanitizer)**:

- Uses ARM64 Top Byte Ignore (TBI) feature for memory tagging
- ~2x overhead vs ASAN's ~2x (similar), but uses only ~15% more memory vs ASAN's 2-3x
- Essential for Android/ARM64 crash analysis
- Detects same bug classes as ASAN with better memory efficiency

**MTE (Memory Tagging Extension)**:

- ARM hardware feature (ARMv8.5+, e.g., Pixel 8, server ARM64)
- Near-zero overhead memory safety in production
- Crashes from MTE-enabled binaries require understanding tag mismatch errors
- Increasingly important as ARM64 adoption grows

**GWP-ASan (Google-Wide Performance ASan)**:

- Sampling-based allocator for production use
- Catches ~1% of heap bugs with minimal overhead
- Deployed in Chrome/Chromium and Android (platform- and version-specific), and available via allocator integrations (e.g., LLVM Scudo)
- Useful for analyzing crashes from production telemetry

**Frida for Dynamic Analysis**:

- Runtime instrumentation without recompilation
- Essential for closed-source binary crash analysis
- Can trace memory operations, hook functions, and dump state
- Covered in detail in later weeks for mobile/binary analysis

These tools become relevant when analyzing crashes from production systems, mobile platforms, or closed-source binaries where traditional ASAN isn't available.

#### GWP-ASan: Production Crash Analysis

GWP-ASan (originally "Google-Wide Performance ASan") is a sampling-based heap error detector designed for production use.

**Where GWP-ASan Runs**:

- **Chrome/Chromium**: Deployed in production (often via feature flags/field trials); used for crash telemetry
- **Android**: Integrated into the platform allocator on many devices; configuration is platform-specific
- **LLVM/Scudo allocator**: Includes GWP-ASan; the easiest way to try it locally is building with `-fsanitize=scudo`
- **Other allocators**: Some allocators implement guarded sampling / GWP-ASan-style mechanisms

**How GWP-ASan Works**:

```text
Traditional ASAN: Every allocation → Shadow memory → Every access checked
GWP-ASan:         Random sample → Guard pages → Only sampled allocs checked

┌─────────────────────────────────────────────────────────────┐
│ Normal Allocations (99.9%)        │ GWP-ASan Sampled (0.1%) │
│ ┌─────┬─────┬─────┬─────┐         │ ┌─────┬─────┬─────┐     │
│ │alloc│alloc│alloc│alloc│         │ │GUARD│alloc│GUARD│     │
│ └─────┴─────┴─────┴─────┘         │ └─────┴─────┴─────┘     │
│ No overhead                       │ Guard pages catch OOB   │
└─────────────────────────────────────────────────────────────┘
```

**Analyzing GWP-ASan Crash Reports**:

GWP-ASan reports look similar to ASAN but with sampling context:

```text
*** GWP-ASan detected a memory error ***
Use-after-free at 0x7f1234567890

Allocation:
  #0 0x7f111 in malloc
  #1 0x7f222 in create_object (object.c:45)
  #2 0x7f333 in main (main.c:123)

Deallocation:
  #0 0x7f444 in free
  #1 0x7f555 in destroy_object (object.c:89)
  #2 0x7f666 in cleanup (main.c:150)

Use-after-free access:
  #0 0x7f777 in use_object (object.c:67)
  #1 0x7f888 in process (main.c:175)

GWP-ASan sampling rate: 1/1000 allocations
```

**Enabling GWP-ASan**:

```bash
# IMPORTANT: GWP-ASan is allocator-integrated. There is no generic "enable it in glibc" switch.
# The most practical way to experiment locally is via LLVM Scudo:
clang -fsanitize=scudo -g program.c -o program_scudo

# Adjust sampling via Scudo (example). Lower SampleRate => more sampling.
# SampleRate=1 means "always sample" (development only).
export SCUDO_OPTIONS=GWP_ASAN_SampleRate=1
./program_scudo < crash_input

# Android - check app eligibility
adb shell getprop | grep gwp
# persist.device_config.runtime_native.gwp_asan.* properties

# Chrome/Chromium - see current docs (flags/config changes over time)
# https://chromium.googlesource.com/chromium/src/+/HEAD/docs/gwp_asan.md
```

**Reproducing GWP-ASan Crashes**:

GWP-ASan crashes are non-deterministic (sampled). To reproduce:

```bash
# Option 1: Use full ASAN to reproduce deterministically
clang -fsanitize=address -g program.c -o program_asan
./program_asan < crash_input

# Option 2: If you can rebuild with Scudo, reproduce under its GWP-ASan integration
clang -fsanitize=scudo -g program.c -o program_scudo
SCUDO_OPTIONS=GWP_ASAN_SampleRate=1 ./program_scudo < crash_input

# Option 3: If you only have a production binary, run repeatedly until it gets sampled
for i in {1..1000}; do
    ./program < crash_input 2>&1 | grep -q "GWP-ASan" && break
done
```

**GWP-ASan vs ASAN for Crash Analysis**:

| Aspect              | GWP-ASan       | ASAN                |
| ------------------- | -------------- | ------------------- |
| **Overhead**        | ~0.1%          | ~200%               |
| **Memory**          | Minimal        | 2-3x                |
| **Detection rate**  | ~1% of bugs    | 100% of bugs        |
| **Use case**        | Production     | Development/fuzzing |
| **Reproducibility** | Low (sampling) | 100%                |
| **Deployment**      | Safe for prod  | Never in prod       |

**Workflow: GWP-ASan Crash → Full Analysis**:

```bash
# 1. Receive GWP-ASan crash from production telemetry
# 2. Extract crash details (allocation stack, free stack, access stack)

# 3. Create reproducer from crash input
echo "$crash_input" > repro.bin

# 4. Build with full ASAN for deterministic reproduction
clang -fsanitize=address -g program.c -o program_asan

# 5. Run ASAN build to get complete analysis
./program_asan < repro.bin
# Now get full ASAN report with 100% detection

# 6. If can't reproduce, the allocation pattern matters
# GWP-ASan only caught it because specific allocation was sampled
# May need to create targeted test case based on stacks
```

**Key Points for GWP-ASan Analysis**:

1. **Sampling means incomplete view**: The bug exists, but you only caught it by luck
2. **Allocation context is crucial**: The allocation stack tells you what was sampled
3. **Use full ASAN to reproduce**: Convert GWP-ASan report to ASAN-reproducible test
4. **Production-only bugs are real**: Some bugs only manifest under real workloads
5. **Check telemetry frequency**: Multiple GWP-ASan hits = higher severity bug

#### Practical Workflow

**Step 1: Initial Fuzzing** (ASAN + UBSAN):

```bash
# Compile with recommended combination
clang -fsanitize=address,undefined -g -O0 -fno-omit-frame-pointer -D_FORTIFY_SOURCE=0 target.c -o target_asan_ubsan

# Fuzz with AFL++
afl-fuzz -i seeds/ -o out/ -m none -- ./target_asan_ubsan @@
```

**Step 2: Periodic MSAN Check**:

```bash
# Compile with MSAN (requires instrumented libc++)
clang++-19 -fsanitize=memory -stdlib=libc++ -fPIE -pie -g -O0 -fno-omit-frame-pointer target.c -o target_msan

# Run corpus through MSAN build
for testcase in out/queue/*; do
    ./target_msan < $testcase
done
```

**Step 3: Multithreaded Target TSAN Check**:

```bash
# Compile with TSAN (use gcc or clang)
gcc -fsanitize=thread -g -O0 -fno-omit-frame-pointer target.c -o target_tsan -lpthread

# Run with diverse inputs
for testcase in out/queue/*; do
    ./target_tsan < $testcase
done
```

**Sanitizer Selection Guide**:

```text
┌─────────────────────────────────────────────────────────────────────┐
│ What are you testing?                                               │
└─────────────────────────────────────────────────────────────────────┘
         │
         ├─ Single-threaded parser/server
         │  └─> ASAN + UBSAN (default choice)
         │      clang -fsanitize=address,undefined ...
         │
         ├─ Multithreaded application
         │  └─> Separate runs: ASAN+UBSAN, then TSAN
         │      gcc -fsanitize=thread ... -lpthread
         │
         ├─ Kernel/crypto code with info leaks
         │  └─> MSAN (separate run, requires instrumented libc++)
         │      clang++ -fsanitize=memory -stdlib=libc++ ...
         │
         └─ Arithmetic-heavy code
            └─> UBSAN (minimal overhead, always enable)
                clang -fsanitize=undefined ...
```

### Example: Combining Sanitizers

**Scenario**: Fuzzing a multithreaded HTTP server

**Phase 1**: ASAN + UBSAN fuzzing (24 hours)

```bash
afl-fuzz -i seeds/ -o findings_asan/ -m none -- ./httpd_asan_ubsan @@
# Found: 3 heap overflows, 2 integer overflows
```

**Phase 2**: MSAN validation (4 hours)

```bash
# Run interesting inputs through MSAN
for crash in findings_asan/crashes/*; do
    ./httpd_msan < $crash
done
# Found: 1 uninitialized variable leading to info leak
```

**Phase 3**: TSAN validation (4 hours)

```bash
# Run corpus through TSAN
for input in findings_asan/queue/*; do
    ./httpd_tsan < $input
done
# Found: 2 data races in request handling
```

**Result**: 8 unique bugs across 3 bug classes

### Practical Exercise

**Task**: Identify and classify 10 ASAN-detected bugs

If you built and fuzzed real targets in Week 2 (for example, libWebP, GStreamer, or your own small parser/HTTP server), consider recompiling **one of those exact targets** with ASAN and running this workflow on the crashes you already found. The synthetic exercises below are fine to start with, but applying the same process to a familiar Week 2 target will make the connection between fuzzing and crash analysis very concrete.

**Provided Test Programs** (compile each with ASAN):
