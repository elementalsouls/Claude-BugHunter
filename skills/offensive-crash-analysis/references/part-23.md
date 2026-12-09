# offensive-crash-analysis (continued - part 23)

```python
#!/usr/bin/env python3
"""
minimize_crash.py - Delta debugging minimizer for command-line argument targets

Usage: python3 minimize_crash.py ./vuln_asan 1 "$(cat crash_input.txt)"
"""
import subprocess
import sys

def crashes(target, test_num, payload, timeout=5):
    """Check if input still crashes"""
    try:
        result = subprocess.run(
            [target, test_num, payload],
            capture_output=True, timeout=timeout
        )
        return result.returncode < 0 or b"ERROR" in result.stderr
    except subprocess.TimeoutExpired:
        return False
    except:
        return False

def minimize(target, test_num, payload):
    """Delta debugging minimization"""
    print(f"[*] Original size: {len(payload)} bytes")

    # Phase 1: Block deletion (binary search)
    block_size = len(payload) // 2
    while block_size >= 1:
        i = 0
        while i < len(payload):
            # Try removing block
            candidate = payload[:i] + payload[i + block_size:]
            if crashes(target, test_num, candidate):
                payload = candidate
                print(f"    Block {block_size}: {len(payload)} bytes")
            else:
                i += block_size
        block_size //= 2

    # Phase 2: Byte-by-byte removal
    i = 0
    while i < len(payload):
        candidate = payload[:i] + payload[i + 1:]
        if crashes(target, test_num, candidate):
            payload = candidate
        else:
            i += 1

    print(f"[+] Minimized size: {len(payload)} bytes")
    return payload

if __name__ == "__main__":
    if len(sys.argv) < 4:
        print(f"Usage: {sys.argv[0]} <target> <test_num> <payload>")
        sys.exit(1)

    result = minimize(sys.argv[1], sys.argv[2], sys.argv[3])
    print(f"[+] Minimal payload: {repr(result)}")
```

**Running the Minimizer**:

```bash
cd ~/crash_analysis_lab

# Create crash input (150 A's triggers stack overflow)
PAYLOAD=$(python3 -c "print('A'*150)")

# Minimize it
python3 minimize_crash.py ./vuln_asan 1 "$PAYLOAD"

# Expected output:
# [*] Original size: 150 bytes
#     Block 75: 75 bytes
#     Block 37: 74 bytes
#     Block 18: 72 bytes
#     Block 4: 68 bytes
#     Block 4: 64 bytes
# [+] Minimized size: 64 bytes
# [+] Minimal payload: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
```

> [!TIP] The minimizer found that **64 bytes** is the minimum payload to trigger the stack overflow.
> Why? The buffer is `char buffer[64]`, and `strcpy` adds a null terminator (`\0`), so 64 chars + 1 null = 65 bytes written, overflowing by exactly 1 byte!

**What Minimization Does**:

```text
Original crash: 150 bytes ("A" * 150)
Pass 1: Block-level deletion (75-byte blocks)
  → 75 bytes (still crashes)
Pass 2: Smaller blocks (37 bytes)
  → 74 bytes
Pass 3: Even smaller (18 bytes)
  → 72 bytes
Pass 4: 4-byte blocks
  → 68 bytes → 64 bytes
Pass 5: Byte-level deletion
  → 64 bytes (minimal crash - no further reduction possible)

Result: 64 chars + null terminator = 65 bytes written to buffer[64]
```

**Batch Minimization (Simple Approach)**:

```bash
cd ~/crash_analysis_lab
mkdir -p minimized

# Minimize each variant using the Python script
for crash in variants/variant_*; do
    name=$(basename "$crash")
    content=$(cat "$crash")
    test_num=$(echo "$content" | cut -d' ' -f1)
    payload=$(echo "$content" | cut -d' ' -f2-)

    echo "Minimizing $name (test=$test_num, ${#payload} bytes)..."

    # Use the minimize_crash.py script (much faster with block deletion)
    result=$(python3 minimize_crash.py ./vuln_asan "$test_num" "$payload" 2>&1 | tail -1)
    min_payload=$(echo "$result" | sed "s/.*Minimal payload: '//;s/'$//")

    echo "$test_num $min_payload" > "minimized/${name}_min"
done

# Expected output:
# Minimizing variant_1_b2f710bc (test=1, 123 bytes)...
# Minimizing variant_4_a87ff679 (test=4, 0 bytes)...
# Minimizing variant_4ddd9d03 (test=1, 149 bytes)...
# Minimizing variant_5_c0c7c76d (test=5, 1 bytes)...

ls -la minimized/
# variant_1_b2f710bc_min  67 bytes  (1 + space + 64 A's = minimal stack overflow)
# variant_4_a87ff679_min   3 bytes  (just "4 " - double-free needs no payload)
# variant_4ddd9d03_min    67 bytes  (same stack overflow)
# variant_5_c0c7c76d_min   3 bytes  (just "5 0" - null deref minimal trigger)
```

> [!TIP] **Minimization Results Analysis:**
>
> - **Stack overflow (test 1)**: Reduced to 64-byte payload (exact buffer size)
> - **Double-free (test 4)**: Reduced to 0-byte payload (crash is payload-independent)
> - **NULL deref (test 5)**: Reduced to "0" (just needs trigger flag)

**Tips for Effective Minimization**:

1. **Use block deletion first**: Much faster than byte-by-byte (O(n log n) vs O(n²))
2. **Set Appropriate Timeout**: ASAN is slow, use 5+ seconds
3. **Verify After Minimization**: Ensure crash still reproduces
4. **Know payload-independent crashes**: UAF/double-free don't need payload minimization

### Corpus Minimization with afl-cmin

**What Is afl-cmin?**:

- Minimizes corpus while preserving coverage
- Keeps smallest inputs that cover all edges
- Essential for efficient continuous fuzzing

> [!WARNING] **Important for vulnerable_suite:**
> Like `afl-tmin`, `afl-cmin` with `@@` passes a **filename**, but `vulnerable_suite` expects command-line arguments.
> For this lab, we demonstrate the concept but note this requires file-input targets in practice.

**Usage (for file-input targets)**:

```bash
# For targets that read from file (@@):
afl-cmin -i corpus_dir -o corpus_min -- ./target @@

# Options:
# -i: Input corpus directory
# -o: Output minimized corpus
# -m: Memory limit (use 'none' to disable)
# -t: Timeout in ms
# -T: Use multiple cores (e.g., -T all)
```

**Python-Based Corpus Minimization (for CLI argument targets)**:

```python
#!/usr/bin/env python3
"""
corpus_minimize.py - Coverage-based corpus minimization for CLI targets

Usage: python3 corpus_minimize.py ./vuln_asan corpus_dir/ corpus_min/
"""
import subprocess
import os
import sys
import re
from pathlib import Path

def get_coverage_signature(target, test_num, payload, timeout=5):
    """Get normalized coverage signature from ASAN output"""
    try:
        result = subprocess.run(
            [target, test_num, payload],
            capture_output=True, timeout=timeout
        )
        # Use stack trace as coverage proxy
        stderr = result.stderr.decode('latin-1', errors='ignore')
        # Extract function names from stack trace
        funcs = re.findall(r'in (\w+)', stderr)
        return tuple(funcs[:5]) if funcs else None
    except:
        return None

def minimize_corpus(target, input_dir, output_dir):
    """Keep smallest input for each unique coverage signature"""
    Path(output_dir).mkdir(exist_ok=True)

    # Group inputs by coverage
    coverage_map = {}  # signature -> (size, path, content)

    for crash_file in Path(input_dir).glob("*"):
        if crash_file.is_dir():
            continue

        # Read as binary to handle non-UTF8 data
        raw = crash_file.read_bytes()
        content = raw.decode('latin-1', errors='ignore').strip()
        parts = content.split(' ', 1)
        test_num = parts[0] if parts else "1"
        payload = parts[1] if len(parts) > 1 else ""

        sig = get_coverage_signature(target, test_num, payload)
        if sig is None:
            continue

        size = len(raw)
        if sig not in coverage_map or size < coverage_map[sig][0]:
            coverage_map[sig] = (size, crash_file.name, raw)

    # Write minimized corpus
    for i, (sig, (size, name, raw)) in enumerate(coverage_map.items()):
        out_path = Path(output_dir) / f"min_{i:04d}_{name}"
        out_path.write_bytes(raw)
        print(f"[+] {name} -> {out_path.name} ({size} bytes)")

    print(f"\n[*] Minimized: {len(list(Path(input_dir).glob('*')))} -> {len(coverage_map)} files")

if __name__ == "__main__":
    if len(sys.argv) < 4:
        print(f"Usage: {sys.argv[0]} <target> <input_dir> <output_dir>")
        sys.exit(1)
    minimize_corpus(sys.argv[1], sys.argv[2], sys.argv[3])
```

**Running Corpus Minimization**:

```bash
cd ~/crash_analysis_lab

# Minimize the variants directory
python3 corpus_minimize.py ./vuln_asan variants/ corpus_min/

# Expected output:
# [+] variant_5_c0c7c76d -> min_0000_variant_5_c0c7c76d (3 bytes)
# [+] variant_4_a87ff679 -> min_0001_variant_4_a87ff679 (2 bytes)
# [+] variant_1_b2f710bc -> min_0002_variant_1_b2f710bc (125 bytes)
#
# [*] Minimized: 4 -> 3 files

ls -la corpus_min/
```

### Practical Exercise

**Task**: Deduplicate and minimize crashes from the vulnerable_suite test cases

**Setup**:

```bash
cd ~/crash_analysis_lab

# Generate ~25 crash inputs (varying payloads for each vuln type)
mkdir -p crashes

# Stack overflow (test 1) - varying lengths
for i in {100..200..20}; do
    echo "1 $(python3 -c "print('A'*$i)")" > crashes/stack_$i.txt
done

# Heap overflow (test 2), UAF (test 3), Double-free (test 4), NULL deref (test 5)
# TODO: Generate 5 variants each with different payloads

ls crashes/ | wc -l
```

**Challenge 1: Stack Hash Deduplication**

Write a script that:

1. Runs each crash through `./vuln_no_protect` with GDB
2. Extracts the backtrace (`bt` command)
3. Normalizes addresses (remove `0x...` to handle ASLR)
4. Computes MD5 hash of normalized stack
5. Groups crashes by unique hash

**Hints**:

- Use `gdb -batch -ex "run ..." -ex "bt" -ex "quit"`
- `sed 's/0x[0-9a-f]\+//g'` removes hex addresses
- Expected result: ~4-5 unique hashes (one per vulnerability type)

**Challenge 2: CASR Classification**

For each unique crash from Challenge 1:

1. Run through `casr-san` with the ASAN build
2. Extract `CrashSeverity.Type` from the JSON report
3. Note which bugs CASR classifies as EXPLOITABLE

**Hints**:

- `casr-san -o output.casrep -- ./vuln_asan <args>`
- `jq -r '.CrashSeverity.Type' output.casrep`
- Some vuln types (heap overflow, UAF) need ASAN to detect!

**Challenge 3: Crash Minimization**

Write a Python minimizer that:

1. Takes a crash file and binary target as input
2. Iteratively removes bytes while crash still reproduces
3. Outputs the minimal crash that still triggers the bug

**Hints**:

- Stack overflow should minimize to ~64 bytes (buffer size)
- Double-free/NULL-deref are already minimal (just the test number)
- Check `subprocess.run()` return code or ASAN output for crash detection
- Binary search is faster than linear removal

**Challenge 4: Variant Discovery**

Find additional crash variants by:

1. Mutating existing crashes with radamsa
2. Running variants through your deduplication pipeline
3. Identifying any new unique stack signatures

**Success Criteria**:

- [ ] Stack hash deduplication script working
- [ ] CASR reports generated for unique crashes
- [ ] At least one crash minimized (stack overflow: 200+ → ~64 bytes)
- [ ] Understand why heap/UAF bugs need ASAN to detect
- [ ] Document each unique bug with trigger command

### Key Takeaways

1. **Deduplication is essential**: Analyzing 100 duplicates wastes time
2. **Multiple methods improve accuracy**: Stack + coverage + CASR severity
3. **Minimization clarifies bugs**: 42 bytes easier than 8KB to understand
4. **Automation enables scale**: Manual triage doesn't scale past dozens of crashes
5. **Verification is critical**: Always confirm minimized crash reproduces bug

### Discussion Questions

1. When might stack-based deduplication give false duplicates (different bugs, same stack)?
2. How does ASLR affect crash deduplication strategies, and how does CASR handle this?
3. What are the risks of over-aggressive test case minimization with afl-tmin (e.g., losing the root cause trigger)?
4. When should you use afl-cmin (corpus minimization) vs afl-tmin (single test case minimization)?

## Day 6: Creating PoC Reproducers and Automation

- **Goal**: Build reliable, minimal Proof-of-Concept reproducers and automate the crash-to-PoC pipeline.
- **Activities**:
  - _Reading_:
    - [Exploit Development Process](https://www.corelan.be/index.php/2009/07/19/exploit-writing-tutorial-part-1-stack-based-overflows/)
  - _Online Resources_:
    - [Python Exploit Development Assistance](https://github.com/Gallopsled/pwntools)
    - [ExploitDB](https://gitlab.com/exploit-database/exploitdb)
  - _Tool Setup_:
    - Python 3 with pwntools
    - Exploit template frameworks
  - _Exercise_:
    - Convert minimized crash to Python PoC script
    - Automate crash→minimize→PoC workflow

### Why Reliable PoCs Matter

**Uses of PoC Scripts**:

- Demonstrate vulnerability to stakeholders
- Enable consistent reproduction for testing
- Foundation for exploit development
- Required for CVE submission
- Facilitate regression testing
- Aid in patch verification

**Quality Criteria**:

1. **Reliability**: Works ≥ 90% of attempts
2. **Clarity**: Code is readable and commented
3. **Minimalism**: No unnecessary complexity
4. **Portability**: Works across similar environments
5. **Safety**: Clearly marked as PoC, not weaponized

### Building PoCs with Python

**Why Python?**:

- Excellent libraries (pwntools, scapy, requests)
- Clear syntax for security researchers
- Easy byte manipulation
- Cross-platform
- Rapid prototyping

**pwntools Installation** (if not already done in Day 1):

```bash
cd ~/crash_analysis_lab
source .venv/bin/activate

# Install pwntools (should already be installed from Day 1)
#pip3 install pwntools

# Verify
python3 -c "from pwn import *; print('pwntools ready')"
```

### PoC Example: Stack Buffer Overflow

**Scenario**: Stack buffer overflow in vulnerable_suite.c (Test Case 1)

**Crash Analysis** (from Day 1):

- Buffer size: 64 bytes in stack_overflow()
- Overflow at: `strcpy(buffer, input)`
- Crash with 64+ bytes (buffer overflow)
- Minimal crash payload: 64 bytes (exact buffer boundary)

> [!NOTE] **ASAN vs Non-ASAN Behavior**
>
> - With ASAN: Crashes immediately at 64+ bytes (detects overflow)
> - Without ASAN: May need more bytes to corrupt return address
> - For reliable PoC, use ASAN build or 100+ byte payload

**PoC Script**:
