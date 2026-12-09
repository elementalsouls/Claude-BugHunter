# offensive-crash-analysis (continued - part 20)

```c
// ~/crash_analysis_lab/src/vuln_http_server.c
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/socket.h>
#include <netinet/in.h>

#define PORT 8888
#define BUFSIZE 1024

typedef struct {
    char method[16];
    char path[64];      // Too small for long paths!
    char version[16];
} http_request_t;

void parse_request(char* raw, http_request_t* req) {
    // BUG: No bounds checking on path!
    sscanf(raw, "%s %s %s", req->method, req->path, req->version);
}

void handle_client(int client_fd) {
    char buffer[BUFSIZE];
    http_request_t* req = malloc(sizeof(http_request_t));
    if (!req) {
        perror("malloc");
        return;
    }

    ssize_t n = read(client_fd, buffer, BUFSIZE - 1);
    if (n > 0) {
        buffer[n] = '\0';
        printf("[*] Received %zd bytes\n", n);
        parse_request(buffer, req);
        printf("[*] Request: %s %s %s\n", req->method, req->path, req->version);
    }
    free(req);
}

int main() {
    int server_fd = socket(AF_INET, SOCK_STREAM, 0);
    if (server_fd < 0) {
        perror("socket");
        return 1;
    }

    struct sockaddr_in addr = {
        .sin_family = AF_INET,
        .sin_port = htons(PORT),
        .sin_addr.s_addr = INADDR_ANY
    };

    setsockopt(server_fd, SOL_SOCKET, SO_REUSEADDR, &(int){1}, sizeof(int));

    if (bind(server_fd, (struct sockaddr*)&addr, sizeof(addr)) < 0) {
        perror("bind");
        return 1;
    }

    if (listen(server_fd, 1) < 0) {
        perror("listen");
        return 1;
    }

    printf("[*] Vulnerable HTTP Server listening on port %d...\n", PORT);

    while(1) {
        int client_fd = accept(server_fd, NULL, NULL);
        if (client_fd < 0) {
            perror("accept");
            continue;
        }
        handle_client(client_fd);
        close(client_fd);
    }
}
```

**Step 1: Build and Test**:

```bash
cd ~/crash_analysis_lab

# Compile with ASan
gcc -g -O0 -fsanitize=address -fno-omit-frame-pointer \
    src/vuln_http_server.c -o vuln_http_server_asan

# Start server in background
./vuln_http_server_asan &
SERVER_PID=$!
sleep 1

# Test normal request
echo -e "GET /index.html HTTP/1.1\r\n\r\n" | nc localhost 8888
# Should work: Request: GET /index.html HTTP/1.1

# Test crash request - single long token overflows the method[16] buffer first
# sscanf stops at whitespace, so we need one long token
python3 -c "print('A'*300 + '\r\n\r\n')" | nc localhost 8888
# ASan reports: heap-buffer-overflow
# WRITE of size 300 at method[16]

# Clean up
kill $SERVER_PID 2>/dev/null
```

**Step 2: Record and Trace with rr**:

```bash
# Record the server handling a crash request
# Terminal 1: Start server under rr
rr record ./vuln_http_server_asan

# Terminal 2: Send crashing request
sleep 2
python3 -c "print('A'*300 + '\r\n\r\n')" | nc localhost 8888

# After crash, replay in GDB
rr replay

# Set breakpoint at handle_client entry
(gdb) break handle_client
(gdb) continue
# Stops when client connects

# Step through to see buffer after read()
(gdb) next
(gdb) next
(gdb) next
(gdb) next   # past read()

# Inspect the received HTTP request
(gdb) print buffer
# $3 = 'A' <repeats 300 times>...

(gdb) print n
#$4 = 305

# Continue to parse_request
(gdb) break parse_request
(gdb) continue

# Now inside parse_request - save checkpoint before overflow
(gdb) checkpoint
# Checkpoint 1 saved
# Trigger the overflow
(gdb) next
# ASan triggers: heap-buffer-overflow
# WRITE of size 300 at req->path (only 64 bytes!)

# Restore checkpoint to inspect pre-crash state
(gdb) restart 1

# Examine the request struct before overflow
(gdb) print *req
# Shows method, path, version fields
(gdb) print sizeof(req->path)
# Shows: 64 (the undersized buffer)

# Examine raw input
(gdb) print raw
# Shows the malicious HTTP request
```

**Step 3: Fill Out Proof Template**:

Complete the Reachability Proof Template for this vulnerability:

1. **Input Source**: `read()` from network socket (TCP port 8888)
2. **Parsing Boundary**: `parse_request()` with `sscanf()`
3. **Sink**: `sscanf()` writing to undersized `req->path[64]`
4. **Data Flow**: `accept()` → `read()` → `parse_request()` → `sscanf()` → heap overflow
5. **Evidence**: rr trace, checkpoint/restart, ASan report showing heap-buffer-overflow

**Deliverable**: A completed Reachability Proof document following the template.

**Success Criteria**:

- All template sections filled in with evidence
- Dynamic trace shows complete path from socket to overflow
- Attack surface correctly assessed (remote, unauthenticated)
- PoC command that triggers crash remotely:
  ```bash
  python3 -c "print('A'*300 + '\r\n\r\n')" | nc localhost 8888
  ```

### Discussion Questions

1. How does attack surface (local vs remote) affect reachability assessment?
2. What are the limitations of coverage-based reachability analysis with DynamoRIO/Lighthouse?
3. How does rr's time-travel debugging change the approach to tracing input propagation compared to traditional forward-only debugging?
4. When might static call graph analysis miss actual execution paths?

## Day 5: Crash Deduplication and Corpus Minimization

- **Goal**: Learn to efficiently deduplicate crashes and minimize test cases for easier analysis.
- **Activities**:
  - _Reading_:
    - "Fuzzing for Software Security Testing and Quality Assurance" by Ari Takanen - Chapter 9: Fuzzing Case Studies
    - [AFL++ Corpus Minimization](https://github.com/AFLplusplus/AFLplusplus/blob/stable/docs/fuzzing_in_depth.md)
  - _Online Resources_:
    - [Test Case Reduction Strategies](https://lcamtuf.coredump.cx/afl/technical_details.txt)
    - [Delta Debugging Algorithm](https://www.st.cs.uni-saarland.de/papers/tse2002/tse2002.pdf)
  - _Tool Setup_:
    - afl-tmin (test case minimizer)
    - afl-cmin (corpus minimizer)
    - creduce / llvm-reduce (for source code)
  - _Exercise_:
    - Deduplicate and minimize crashes from vulnerable_suite
    - Reduce crash input to minimal reproducer

### Lab Setup: Building AFL-Instrumented Binary

For coverage-based deduplication and AFL tools (afl-tmin, afl-cmin), you need an AFL-instrumented build:

```bash
cd ~/crash_analysis_lab/src

# Build AFL-instrumented version (requires AFL++ installed)
afl-clang-fast -g -o ../vuln_afl vulnerable_suite.c

# Verify instrumentation
afl-showmap -o /dev/null -- ../vuln_afl 1 "test"
# Should show output similar to:
# [+] Hash of coverage map: cfa0609563552e5b
# [+] Captured 2 tuples (map size 26, highest value 1, total values 2) in '/dev/null'.
```

> [!NOTE] If you don't have AFL++ installed, you can skip the coverage-based methods and use stack-hash or CASR-based deduplication instead.

### Why Deduplication and Minimization Matter

**The Problem**:

- Fuzzing generates thousands of crashes
- Many are duplicates (same bug, different input)
- Large inputs make analysis difficult
- Need efficient prioritization

**Benefits of Deduplication**:

- Focus on unique bugs, not symptoms
- Reduce analysis time from days to hours
- Better resource allocation
- Clear bug count for tracking

**Benefits of Minimization**:

- Smaller inputs easier to understand
- Faster crash reproduction
- Clearer root cause identification
- Simpler exploit development

### Crash Deduplication Strategies

#### Method 1: Stack Trace Hashing

**Concept**: Hash the call stack to identify unique crashes

**Pros**:

- Fast and simple
- Deterministic
- No special tools needed

**Cons**:

- Different stacks can be same bug
- Non-deterministic bugs may vary
- Address randomization affects hashing

**Implementation**:

```bash
#!/bin/bash
# dedupe_by_stack.sh
cd ~/crash_analysis_lab

for crash in crashes/*; do
    # Get stack trace
    stack=$(gdb -batch \
        -ex "run < $crash" \
        -ex "bt" \
        -ex "quit" \
        ./vuln_no_protect 2>&1 | grep "^#")

    # Hash stack (ignore addresses)
    hash=$(echo "$stack" | \
        sed 's/0x[0-9a-f]\{8,16\}//g' | \
        md5sum | cut -d' ' -f1)

    # Create directory for this hash
    mkdir -p deduped/$hash

    # Copy first crash with this hash
    if [ ! -f deduped/$hash/crash ]; then
        cp $crash deduped/$hash/crash
        echo "$crash -> $hash"
    fi
done

echo "Unique crashes: $(ls -1 deduped/ | wc -l)"
```

#### Method 2: Coverage-Based Deduplication

**Concept**: Hash the code coverage path

**Pros**:

- More accurate than stack traces
- Captures execution flow
- Works with non-deterministic crashes

**Cons**:

- Requires instrumentation
- Slower than stack hashing
- May over-deduplicate

**Implementation**:

```bash
#!/bin/bash
# dedupe_by_coverage.sh
cd ~/crash_analysis_lab

mkdir -p deduped

for crash in crashes/*; do
    name=$(basename "$crash")

    # Get a stable coverage signature from afl-showmap output.
    # -q: quiet
    # -e: edges only (ignore hit counts)
    # -o: output file
    # -H: file that replaces @@ (file-input targets)
    # Note: Requires AFL-instrumented build (afl-clang-fast)
    afl-showmap -q -e -o "/tmp/${name}.cov" -H "$crash" -- ./vuln_afl @@ >/dev/null 2>&1 || true

    hash=$(md5sum "/tmp/${name}.cov" | cut -d' ' -f1)
    mkdir -p "deduped/$hash"

    if [ ! -f "deduped/$hash/crash" ]; then
        cp "$crash" "deduped/$hash/crash"
    fi
done
```

#### Method 3: CASR-Based Deduplication (Recommended)

**Concept**: Use CASR's semantic crash classification

**Pros**:

- Semantically meaningful (23 severity types)
- Built-in clustering algorithm
- Modern, actively maintained
- Considers crash type, location, and severity

**Cons**:

- Requires ASAN build for best results
- Some setup required

**Implementation**:

```bash
#!/bin/bash
# dedupe_by_casr.sh
cd ~/crash_analysis_lab

# Generate CASR reports for each crash
for crash in crashes/*; do
    name=$(basename $crash)
    casr-san -o casrep/${name}.casrep -- ./vuln_asan < $crash 2>/dev/null
done

# Use CASR's built-in clustering
casr-cluster -c casrep/ deduped/

# Review clusters
echo "Unique crash clusters:"
for cluster in deduped/cl*; do
    count=$(ls -1 $cluster/*.casrep 2>/dev/null | wc -l)
    # Get representative crash type
    type=$(jq -r '.CrashSeverity.ShortDescription' $cluster/*.casrep 2>/dev/null | head -1)
    echo "  $(basename $cluster): $count crashes - $type"
done

# Expected output (example):
# Number of clusters: 8
# Unique crash clusters:
#   cl1: 1 crashes - double-free
#   cl2: 1 crashes - AbortSignal
#   cl3: 1 crashes - heap-buffer-overflow(write)
#   cl4: 1 crashes - DestAvNearNull
#   cl5: 1 crashes - DestAvNearNull
#   cl6: 1 crashes - stack-buffer-overflow(write)
#   cl7: 1 crashes - heap-use-after-free(read)
#   cl8: 3 crashes - ReturnAv
#   clerr: 2 crashes - AbortSignal
```

> [!NOTE] The `clerr` cluster contains crashes that CASR couldn't fully classify
> (e.g., AbortSignal from ASAN reports without clear memory corruption).
> The DestAvNearNull clusters indicate potential NULL pointer dereferences.

**Alternative: Pwndbg-Based Analysis** (Interactive):

> [!WARNING] The crash files in this lab contain test numbers and inputs formatted for the ASAN build. For GDB analysis, you need to pass arguments directly rather than via stdin.
