# offensive-initial-access (continued - part 4)

**Content Obfuscation:**

- JavaScript obfuscation and anti-debugging
- WebAssembly (WASM) payloads difficult to analyze
- Steganography in images and media files
- Base64 encoding chains and custom encodings
- Dynamic code generation client-side

**Browser Exploitation:**

- Abuse of browser features (Service Workers, Web Workers)
- IndexedDB and LocalStorage for persistent staging
- Browser extension vulnerabilities
- WebRTC for peer-to-peer C2 channels
- Progressive Web App (PWA) installation for persistence

**Sandbox Evasion:**

- Environment detection (headless browser, VM detection)
- Time-based triggers and user interaction requirements
- Geolocation and timezone checks
- Canvas fingerprinting to identify analysis systems
- Delayed payload execution after extended user interaction

**Network Layer Evasion:**

- Domain generation algorithms (DGA) for C2
- Fast-flux DNS to evade blocking
- Content delivery network (CDN) abuse for hosting
- Domain fronting and domain borrowing
- Cloud provider IP reputation leveraging

**Detection Strategies:**

- Deploy TLS inspection with proper certificate handling
- Implement behavioral analysis beyond signature matching
- Monitor for unusual browser behavior patterns
- Track anomalous DNS queries and WebSocket connections
- Analyze JavaScript execution patterns in browser telemetry

#### Content Injection (MITRE T1659)

Adversaries inject malicious content into systems via online network traffic interception and modification:

##### Attack Mechanisms

**Man-in-the-Middle Content Modification:**

- HTTP response injection (unencrypted traffic)
- TLS downgrade attacks to enable injection
- Compromised proxies modifying legitimate content
- ISP/network provider level injection
- Public WiFi attack scenarios

**DNS Hijacking for Content Delivery:**

- Compromised DNS servers returning malicious IPs
- DNS cache poisoning on recursive resolvers
- Rogue DHCP servers providing malicious DNS
- DNS rebinding attacks for local network access
- NXDOMAIN hijacking by ISPs

**BGP Hijacking for Large-Scale Campaigns:**

- Border Gateway Protocol route hijacking
- Traffic redirection to attacker-controlled servers
- Man-in-the-middle at internet backbone level
- Difficult to detect for end users
- Affects entire regions or networks

**CDN Compromise for Supply Chain Injection:**

- Compromise of content delivery networks
- Injection into popular JavaScript libraries
- Waterhole attacks via trusted CDN assets
- Package repository compromise (npm, PyPI)
- Browser extension supply chain attacks

**WebSocket Injection:**

- Hijacking WebSocket connections
- Injecting commands into real-time applications
- Chat application and gaming platform abuse
- IoT device control channel interception

**HTTP Header Injection:**

- Manipulating response headers
- Setting malicious `Content-Security-Policy`
- Cache poisoning via header manipulation
- Cookie injection and session hijacking

##### Practical Attack Examples

**Example 1: Public WiFi MitM:**

```
1. Victim connects to rogue WiFi access point
2. Attacker intercepts HTTP traffic
3. Inject malicious JavaScript into legitimate pages
4. JavaScript exfiltrates credentials or downloads malware
5. Victim believes they're on legitimate website
```

**Example 2: DNS Hijacking Campaign:**

```
1. Compromise home router DNS settings
2. Redirect banking.com to attacker's server
3. Serve phishing page identical to legitimate site
4. Harvest credentials and relay to real site
5. Victim unaware of compromise
```

**Example 3: BGP Hijacking:**

```
1. Announce more specific BGP routes for target IP range
2. Internet routes traffic through attacker's network
3. Intercept and modify TLS handshakes (requires cert compromise)
4. Or simply collect metadata and routing information
```

## Diagrams

```mermaid
flowchart TB
    subgraph "Internet"
        Attack["Attack Vector"]
    end

    subgraph "Perimeter Security"
        SEG["Secure Email Gateway"]
        SWG["Secure Web Gateway"]
        DNS["Secure DNS"]
    end

    subgraph "Endpoint Security"
        AV["Antivirus"]
        EDR["EDR/XDR"]
    end

    Attack -->|Email Threats| SEG
    Attack -->|Web Threats| SWG
    Attack -->|DNS Queries| DNS

    SEG --> AV
    SWG --> AV
    DNS --> AV

    AV --> EDR

    EDR -->|Protection| Endpoint[("Protected\nEndpoint")]
```

#### Antivirus

```mermaid
flowchart TD
    subgraph "Antivirus Analysis Pipeline"
        direction LR
        A[Static Analysis] --> B[Heuristic Analysis];
        B --> C[Cloud Reputation Check / Sandboxing];
        C --> D[Machine Learning Analysis];
        D --> E[Emulation];
        E --> F[Behavioral Analysis];
    end

    subgraph "Evasion Techniques"
        direction TB
        EvadeStatic[Write Custom Malware / Obfuscate] --> A;
        EvadeHeuristic[Blend In / Polymorphism] --> B;
        EvadeCloud[Backdoor Legitimate Binaries / Containers / DLLs / Environmental Keying] --> C;
        EvadeML[Trial & Error / Obfuscation] --> D;
        EvadeEmulation[Time Delay / Environmental Keying] --> E;
        EvadeBehavioral[Avoid Suspicious APIs / Low & Slow / Unhooking / Direct Syscalls] --> F;
    end

    subgraph "Detection Outcome"
        F --> G{Detected?};
        G -- Yes --> H[Blocked];
        G -- No --> I[Execution Allowed];
    end

    classDef evasion fill:#b7b,stroke:#333,stroke-width:2px,color:#333;
    class EvadeStatic,EvadeHeuristic,EvadeCloud,EvadeML,EvadeEmulation,EvadeBehavioral evasion;
```
