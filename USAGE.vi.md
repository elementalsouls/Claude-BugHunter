# Claude-BugHunter — Hướng dẫn sử dụng

**Ngôn ngữ khác:** [English](USAGE.md)

Một hướng dẫn thực hành để dùng gói Claude-BugHunter 85 skill cho săn lỗi (chương trình bounty, pentest được ủy quyền, CTF, nghiên cứu lỗ hổng) **và các đợt red team bên ngoài** chống lại mục tiêu doanh nghiệp. Tài liệu này bao phủ những gì có trong gói, cách chúng kết hợp, và cách dùng nó trên một đợt kiểm thử thật từ khâu tiếp nhận tới bounty được trả (hoặc sản phẩm bàn giao cuối cùng cho khách hàng).

> Được xây dựng và kiểm chứng qua các đợt red team và săn lỗi được ủy quyền — đã phơi bày bốn khoảng trống năng lực bug bounty và năm khoảng trống nữa quanh chuỗi tấn công nền tảng, phát hiện IR giữa đợt, và báo cáo hướng tới khách hàng. Chồng công cụ cuối cùng được ghi lại ở đây xử lý cả hai chế độ.

---

## 0. Hoàn toàn mới? Bắt đầu ở đây

Phần này dành cho người **chưa từng dùng gói này, chưa từng dùng Claude Code, hoặc chưa từng săn lỗi**. Nếu bạn đã quen với bất kỳ thứ nào trong đó, lướt tới Phần 1.

### Gói này là gì, nói bằng ngôn ngữ bình dân?

Nó là một bộ sưu tập 85 tệp markdown (gọi là **skill**) biến Claude Code thành một trợ lý săn lỗi có phương pháp.

Không có gói này, hỏi Claude *"đây có phải XSS không?"* bạn nhận một câu trả lời chung chung. Có gói này được cài, cùng câu hỏi đó nạp skill `hunt-xss` — chứa các mẫu phát hiện cụ thể từ hơn 681 báo cáo đã công bố, đúng những payload đã từng hiệu quả, và một cổng kiểm chứng ngăn bạn nộp một báo cáo lỗi dương tính giả.

Bạn không "học" gói này. Bạn cài nó một lần, rồi mô tả thứ bạn đang kiểm thử bằng ngôn ngữ tự nhiên, và skill liên quan tự nạp. Bạn đọc nó cùng Claude và làm theo các bước.

### Bạn CẦN có gì trước khi bắt đầu

1. **Một laptop chạy macOS, Linux, hoặc Windows** — macOS/Linux dùng bash, Windows dùng PowerShell gốc.
2. **Claude Code đã cài** (từ https://claude.ai/download) — đây là ứng dụng CLI, không phải Claude.ai trong trình duyệt của bạn.
3. **Một gói Claude trả phí** (Pro/Team/Max) hoặc một khóa API Anthropic có số dư. Claude.ai miễn phí không gồm Claude Code.
4. **Ứng dụng terminal đang mở** và sẵn lòng sao chép-dán 3 lệnh.
5. **Một mục tiêu bạn được ủy quyền kiểm thử** — nghĩa là một trong: (a) bạn sở hữu nó, (b) nó nằm trong danh sách trong-phạm vi của một chương trình bug bounty, (c) bạn có thư cam kết pentest đã ký, hoặc (d) nó là một trang luyện tập cố ý có lỗ hổng (OWASP Juice Shop, Vulnweb, HackTheBox, v.v.).

### Những gì bạn KHÔNG cần

- ❌ Bạn không cần biết viết mã khai thác. Các skill gồm sẵn payload hoạt động được.
- ❌ Bạn không cần biết Burp Suite. Nó là tùy chọn. Skill hoạt động với curl + trình duyệt.
- ❌ Bạn chưa cần tài khoản bug bounty. Bạn có thể luyện trên OWASP Juice Shop trước.
- ❌ Bạn không cần đọc cả 85 skill. Chúng tự nạp khi liên quan.
- ❌ Bạn không cần Python ngoài việc `python --version` chạy được (chạy `python3 --version` trên macOS/Linux).

### 30 phút đầu tiên của bạn

Mở terminal. Sao chép-dán khối dành cho nền tảng của bạn:

```bash
# macOS / Linux
# 1. Get the bundle
mkdir -p ~/security-research && cd ~/security-research
git clone https://github.com/elementalsouls/Claude-BugHunter.git
cd Claude-BugHunter

# 2. Install (copies 85 skills + 16 commands into Claude Code)
bash scripts/install.sh

# 3. Reload your shell so the 'hunt' command becomes available
source ~/.zshrc 2>/dev/null || source ~/.bashrc

# 4. Verify — running 'hunt' with no args should print usage info
hunt
```

```powershell
# Windows (PowerShell)
# 1. Get the bundle
New-Item -ItemType Directory -Force -Path "$HOME\security-research"
cd "$HOME\security-research"
git clone https://github.com/elementalsouls/Claude-BugHunter.git
cd Claude-BugHunter

# 2. Install (copies 85 skills + 16 commands into Claude Code)
pwsh ./scripts/install.ps1

# 3. Reload your profile so the 'hunt' command becomes available
. $PROFILE

# 4. Verify — running 'hunt' with no args should print usage info
hunt
```

Dòng cuối nên in ra:
```
Usage: hunt <target-name>
Creates a new engagement folder at $HUNT_BASE/<target-name>
Default $HUNT_BASE is /Users/you/Targets
```

Nếu nó báo `command not found` (macOS/Linux) hoặc `not recognized` (Windows), khởi động lại terminal hoàn toàn và thử lại. Vẫn lỗi? Tới [INSTALL.vi.md → Khắc phục sự cố](INSTALL.vi.md#khắc-phục-sự-cố).

### Chọn một mục tiêu luyện tập

Nếu đây là lần đầu, **đừng chĩa cái này vào một chương trình bug bounty thật vội**. Luyện trên một trang cố ý có lỗ hổng trước để bạn quen quy trình trước khi có lợi ích thật bị đe dọa.

Ba mục tiêu đầu tốt:

| Mục tiêu | URL | Vì sao |
|---|---|---|
| **OWASP Juice Shop** | https://juice-shop.herokuapp.com (hoặc `docker run bkimminich/juice-shop`) | Thiết kế để học, mọi lỗi OWASP Top 10 đều có trong đó, không lo về ủy quyền |
| **Acunetix testphp** | http://testphp.vulnweb.com | Công khai, cố ý có lỗ hổng, không cần đăng ký |
| **HackerOne CTF (Hacker101)** | https://www.hacker101.com/ | Thử thách CTF miễn phí của HackerOne, có hướng dẫn giải |

### Đi qua cuộc săn đầu tiên của bạn trên một mục tiêu luyện tập

```bash
# Set up an engagement folder
hunt juiceshop-practice
cd ~/Targets/juiceshop-practice

# Open Claude Code in this folder
claude
```

Claude Code mở ra. Bạn sẽ thấy một prompt đang chờ bạn gõ. Sao chép-dán đoạn này:

> *I'm practicing on OWASP Juice Shop running at https://juice-shop.herokuapp.com. This is a deliberately vulnerable training app, no authorization concerns. Walk me through finding my first bug — start with how to do recon on this target.*

**Điều gì xảy ra tiếp theo:**
- Claude đọc `CLAUDE.md` của bạn (tệp ngữ cảnh đợt kiểm thử mà `hunt` đã tạo)
- Claude kích hoạt `bb-methodology` (quy trình 6 giai đoạn) và dẫn bạn qua Giai đoạn 1 (Phạm vi)
- Claude hỏi: *"Is this practice / training mode? (No real submissions, just learning.)"* — nói **yes**
- Claude kích hoạt `web2-recon` hoặc `offensive-osint` và cho bạn các lệnh cụ thể để chạy

**Bạn làm theo.** Mỗi lần Claude cho bạn một lệnh, dán nó vào một tab terminal khác và chạy. Nói cho Claude biết kết quả trả về là gì. Claude sẽ phát hiện các mẫu có lỗ hổng và kích hoạt skill `hunt-*` khớp.

Ví dụ, khi bạn tìm thấy endpoint `/api/users` của Juice Shop với một tham số `id`, Claude nạp `hunt-idor` và dẫn bạn qua việc kiểm thử Insecure Direct Object Reference (tham chiếu đối tượng trực tiếp không an toàn).

### Lỗi người mới thường gặp (và cách gói này ngăn chúng)

1. **Nộp báo cáo cho "200 OK trên /admin mà không cần auth"** — đường dẫn trả 200 nhưng nội dung là trang đăng nhập. Gói bắt được việc này: Q6 của `triage-validation` đòi tác động cụ thể (dữ liệu admin thật được hiển thị), không phải "về kỹ thuật là có thể."
2. **Kiểm thử trên tài sản ngoài phạm vi** — gói bắt được việc này: Q3 của `triage-validation` hỏi rõ về phạm vi.
3. **Nộp các phát hiện nằm trong danh sách không-bao-giờ-nộp** (thiếu header bảo mật, clickjacking trên trang không nhạy cảm, v.v.) — gói bắt được việc này: Q7 của `triage-validation` có danh sách từ chối.
4. **Chia sẻ ảnh chụp màn hình để lộ cookie/PII** — gói bắt được việc này: skill `evidence-hygiene` dẫn bạn qua giao thức che chắn TRƯỚC khi bạn chụp màn hình.
5. **Brute-force một form đăng nhập 10.000 lần và bị cấm IP** — gói bắt được việc này: `m365-entra-attack` + Phần 3 của `bb-methodology` thực thi giới hạn số lần thử theo người dùng (tối đa 1-2) với phép toán Smart Lockout.

### Hỏi xin giúp đỡ ở đâu

- Tác giả gói: [GitHub Issues](https://github.com/elementalsouls/Claude-BugHunter/issues)
- Hacker Slack dành cho thợ săn bug bounty của HackerOne
- Discord của Bugcrowd
- Reddit r/bugbounty (đọc trước, tìm thứ hai, hỏi cuối cùng)

### Khi bạn sẵn sàng cho một mục tiêu bug bounty thật

Khi bạn đã luyện trên Juice Shop và chạy qua toàn bộ quy trình (recon → hunt → triage → report) ít nhất một lần:

1. Đăng ký HackerOne (`hackerone.com`) và/hoặc Bugcrowd (`bugcrowd.com`)
2. Duyệt các chương trình công khai — lọc theo **"VDP"** (chương trình công bố lỗ hổng, không trả tiền nhưng ít căng thẳng hơn) trước
3. Đọc kỹ trang phạm vi của chương trình — dán nó vào Claude và nhờ nó phân tích bằng `bb-methodology`
4. Chạy `hunt <program-slug>` và bắt đầu cùng quy trình bạn đã luyện

Các skill hành xử giống nhau trên mục tiêu thật và mục tiêu luyện tập. Khác biệt duy nhất là báo cáo bạn tạo ở cuối sẽ đi tới một chương trình thật, không phải thùng rác.

---

## 1. Tổng quan kiến trúc

Chồng công cụ ánh xạ tới một quy trình bug bounty 6 giai đoạn. Mỗi giai đoạn có bộ skill riêng; các skill kết hợp từ trái sang phải xuyên quy trình.

```
1 SCOPE  →  2 RECON  →  3 HUNT  →  4 VALIDATE  →  5 CAPTURE  →  6 REPORT
```

| Giai đoạn | Bạn đang làm gì | Skill chính |
|---|---|---|
| **1. Phạm vi** | Đọc luật chương trình, quyết định trong/ngoài, dựng khung thư mục đợt kiểm thử | `bug-bounty`, `bb-methodology`, `osint-methodology` + lệnh shell `hunt <target>` |
| **2. Recon** | Khám phá tài sản, liệt kê tên miền con, ánh xạ endpoint, săn bí mật | `offensive-osint`, `web2-recon`, `bb-local-toolkit` |
| **3. Săn** | Kiểm thử chủ động các lỗi trong từng lớp lỗ hổng cụ thể | 58 skill `hunt-*` + 7 skill nền tảng doanh nghiệp (M365/Okta/cloud-IAM/vCenter/VPN/SharePoint/APK) + `security-arsenal` |
| **4. Kiểm chứng** | Quyết định một manh mối có thực sự là lỗi đáng báo cáo không | `triage-validation` (Cổng 7 Câu Hỏi) qua `/triage` hoặc `/validate` |
| **5. Ghi lại** | Ảnh chụp PoC, tệp HAR, che bằng chứng | `evidence-hygiene` |
| **6. Báo cáo** | Soạn và nộp | `report-writing`, `bugcrowd-reporting` |

Xem [docs/architecture.md](docs/architecture.md) để biết phân tích chi tiết hơn.

---

## 2. Kho skill (tổng 85 skill)

### Skill quy trình — xương sống của mọi đợt kiểm thử

| Skill | Mục đích | Tự kích hoạt khi |
|---|---|---|
| `bug-bounty` | Bộ điều phối chính — kéo các skill khác vào khi cần | "start a hunt", "bug bounty workflow" |
| `bb-methodology` | Quy trình 5 giai đoạn + tư duy săn | "how do I plan", "where do I start" |
| `osint-methodology` | Khung recon, đồ thị tài sản, ngân sách thời gian | "how to scope", "external recon plan" |

### Recon — lớp khám phá

| Skill | Mục đích | Tự kích hoạt khi |
|---|---|---|
| `offensive-osint` | Kho 15 tài liệu tham chiếu probe/regex/dork — nạp theo yêu cầu | liệt kê tên miền con, quét bí mật, khám phá GraphQL, hạ tầng danh tính |
| `web2-recon` | Liệt kê tên miền con, khám phá máy chủ, thu thập URL | "find all subdomains of X" |
| `bb-local-toolkit` | Bộ định tuyến cho các repo bug bounty clone cục bộ | "which tool for X", trỏ tới chồng cục bộ |

### Săn — 58 skill web theo lớp

Mỗi skill tập trung vào một lớp lỗ hổng với các mẫu phát hiện, payload, bảng bypass, và cơ hội chuỗi khai thác rút từ các báo cáo bug bounty đã công bố.

| Skill | Lớp |
|---|---|
| `hunt-rce` | Thực thi mã từ xa (trả thưởng cao nhất) |
| `hunt-sqli` | SQL injection / NoSQL injection |
| `hunt-xss` | XSS reflected, stored, DOM, blind |
| `hunt-ssrf` | Giả mạo yêu cầu phía máy chủ (SSRF) + 11 kỹ thuật bypass IP |
| `hunt-xxe` | XML external entity |
| `hunt-idor` | IDOR / ủy quyền cấp đối tượng bị hỏng |
| `hunt-csrf` | Giả mạo yêu cầu xuyên trang (CSRF) (cần chuỗi khai thác) |
| `hunt-oauth` | Lỗi OAuth 2.0 / OIDC |
| `hunt-graphql` | Riêng cho GraphQL (introspection, bypass APQ, IDOR qua node()) |
| `hunt-saml` | Tấn công SAML / SSO (XSW, bóc chữ ký) |
| `hunt-ato` | 9 con đường chiếm tài khoản |
| `hunt-mfa-bypass` | 7 mẫu bypass MFA / 2FA |
| `hunt-business-logic` | Lỗi logic (double-spend qua race condition, lạm dụng mã giảm giá) |
| `hunt-race-condition` | Lỗi đồng thời (TOCTOU, khai thác yêu cầu song song) |
| `hunt-cache-poison` | Đầu độc bộ nhớ đệm web + đánh lừa bộ nhớ đệm |
| `hunt-http-smuggling` | Buôn lậu yêu cầu CL.TE / TE.CL / H2.CL |
| `hunt-ssti` | Tiêm mẫu phía máy chủ (SSTI) (Jinja2, Twig, Freemarker, ERB) |
| `hunt-file-upload` | Bypass tải tệp lên (10 kỹ thuật: đuôi kép, magic bytes, polyglot) |
| `hunt-auth-bypass` | Xác thực / kiểm soát truy cập bị hỏng |
| `hunt-api-misconfig` | Gán hàng loạt (mass assignment), tấn công JWT, prototype pollution, CORS |
| `hunt-cloud-misconfig` | Cấu hình sai AWS/GCP/Azure/K8s |
| `hunt-subdomain` | Chiếm tên miền con (dấu vết hơn 27 nhà cung cấp) |
| `hunt-llm-ai` | Prompt injection, buôn lậu ASCII, lỗi AI agent |
| `hunt-aspnet` | Giải tuần tự ASP.NET ViewState, machineKey, WebForms, bypass request-validator |
| `hunt-sharepoint` | SharePoint tại chỗ (chuỗi ToolShell, SOAP ẩn danh, liệt kê SafeControl, FormDigest) |
| `hunt-ntlm-info` | Tiết lộ topo AD ẩn danh qua NTLM Type-2 |
| `hunt-misc` | Bao quát các lớp ít gặp hơn |
| `hunt-fintech-graphql` | Mutation GraphQL chuyển tiền, IDOR sổ cái, lạm dụng độ chính xác thập phân, bypass khóa idempotency |

Cộng thêm `hunt-dispatch` — bộ định tuyến meta mà lệnh slash `/hunt` dùng để chọn chế độ Red Team hay WAPT và nạp đúng bộ skill.

**Cách tự kích hoạt hoạt động**: chỉ cần mô tả thứ bạn đang kiểm thử — vd: *"I see a `?url=` parameter on this endpoint"* — và Claude chỉ nạp `hunt-ssrf`. Bạn không gọi chúng theo tên. Bộ khớp skill nhìn vào văn xuôi của bạn và kích hoạt dựa trên trường mô tả.

### Tấn công nền tảng doanh nghiệp — 7 skill (lớp red team)

Cần cho công việc red team bên ngoài nơi mục tiêu là toàn bộ tài sản doanh nghiệp thay vì một ứng dụng web đơn lẻ.

| Skill | Mục đích |
|---|---|
| `m365-entra-attack` | M365 / Entra ID — mã AADSTS, liệt kê người dùng, phép toán Smart Lockout, bypass CA, ROPC, luồng trình duyệt SAML SSO |
| `okta-attack` | Okta-as-IdP — khám phá tenant, liệt kê yếu tố xác thực, làm mệt push (push fatigue), lạm dụng FastPass, can thiệp redirect_uri OIDC |
| `cloud-iam-deep` | Leo thang đặc quyền IAM AWS / Azure / GCP — chuỗi STS, IMDS, token SA của K8s, confused-deputy |
| `vmware-vcenter-attack` | Chuỗi CVE vSphere / vCenter / Workspace ONE / Aria (CVE-2021-21972 → CVE-2024-37085) |
| `enterprise-vpn-attack` | Thiết bị SSL VPN — Cisco ASA, Fortinet, Citrix NetScaler, PAN GlobalProtect, Pulse/Ivanti, SonicWall, F5 |
| `apk-redteam-pipeline` | Thu thập APK Android → jadx → grep bí mật → gắn thiết bị đo Frida |
| `supply-chain-attack-recon` | Dep-confusion, tiêm vào GH Actions, khai thác SBOM, phơi bày container registry |

### Kỹ thuật red team — 2 skill

| Skill | Mục đích |
|---|---|
| `redteam-mindset` | Kỷ luật người vận hành — các điều chỉnh tư duy tách bảo mật tấn công khỏi WAPT phòng thủ. Nạp khi bắt đầu mọi đợt red team. |
| `mid-engagement-ir-detection` | Phát hiện SOC vá giữa đợt kiểm thử, hoạt động của kẻ tấn công bên ngoài, dịch chuyển đường cơ sở → chuyển các quan sát thành phát hiện bàn giao được |

### Hỗ trợ săn — payload và chuyên biệt

| Skill | Mục đích |
|---|---|
| `security-arsenal` | Thư viện payload XSS / SSRF / SQLi / SSTI / IDOR / SAML |
| `web3-audit` | Kiểm toán hợp đồng thông minh (10 lớp lỗi, mẫu PoC Foundry) |
| `meme-coin-audit` | Phát hiện rug-pull token |

### Kiểm chứng — cổng trước khi báo cáo

| Skill | Mục đích | Lệnh slash |
|---|---|---|
| `triage-validation` | Cổng 7 Câu Hỏi, 4 cổng trước-khi-nộp, danh sách không-bao-giờ-nộp | `/triage`, `/validate` |

### Ghi lại — vệ sinh bằng chứng

| Skill | Mục đích |
|---|---|
| `evidence-hygiene` | Che cookie, thanh đen PII, làm sạch HAR, mẫu ảnh chụp Burp/Console |

### Báo cáo — nộp bài

| Skill | Mục đích | Lệnh slash |
|---|---|---|
| `report-writing` | Mẫu báo cáo H1 / Bugcrowd / Intigriti / Immunefi, CVSS 3.1 + 4.0 | `/report` |
| `bugcrowd-reporting` | Riêng cho Bugcrowd: tìm VRT, đoạn đề nghị mức độ nghiêm trọng, phản biện OOS | (nạp cùng report-writing) |
| `redteam-report-template` | Sản phẩm bàn giao hướng tới khách hàng: Chủ đề / Quan sát / Mô tả / Tác động / Khuyến nghị / PoC. MD + DOCX với ảnh chụp nhúng. | (tự nạp khi phạm vi là red team) |

---

## 3. Lớp tích hợp

| Công cụ | Mục đích | Thiết lập |
|---|---|---|
| **Burp MCP** | Claude đọc/phát lại lưu lượng HTTP trực tiếp từ lịch sử proxy của Burp — loại bỏ việc dán-curl-vào-chat thủ công | Burp Suite + tiện ích MCP Server (cổng 9876) → `claude mcp add burp -s user -- java -jar ~/.BurpSuite/mcp-proxy/mcp-proxy-all.jar` |
| **Lệnh `hunt <target>`** | Dựng khung `~/Targets/<name>/` với CLAUDE.md, scope.md, findings/, evidence/, submissions.txt | macOS/Linux: `source ~/.claude/scripts/hunt.sh` trong `.zshrc` · Windows: `. "$HOME\.claude\scripts\hunt.ps1"` trong `$PROFILE` |
| **Anthropic API (tách khỏi Claude Max)** | Vận hành `public-skills-builder` để tái tạo skill định kỳ | `console.anthropic.com/billing` → khóa API → `export ANTHROPIC_API_KEY=...` |
| **HackerOne API** | Kéo các báo cáo đã công bố cho công cụ xây skill | `hackerone.com/settings/api_token` → `H1_API_KEY=username:token` trong `.env` |

**Quan trọng — Claude Max ≠ API.** Claude Max cho bạn Claude Code + chat. Anthropic API tính tiền theo token, thanh toán riêng. Bạn cần cả hai khóa nếu muốn chạy các công cụ sinh skill.

---

## 4. Cây quyết định — skill nào cho việc nào

| Việc / câu hỏi | Skill |
|---|---|
| "Tôi muốn bắt đầu một đợt kiểm thử mới trên `target.com`" | Chạy `hunt target` (lệnh shell). Đọc CLAUDE.md được tạo. |
| "Tôi nên lập kế hoạch cuộc săn này thế nào?" | `bb-methodology` + `osint-methodology` |
| "Tìm tên miền con / endpoint / bí mật bị lộ" | `offensive-osint` + `web2-recon` |
| "Công cụ nào trong chồng cục bộ của tôi làm X?" | `bb-local-toolkit` |
| "Tôi đang săn [lớp lỗ hổng]" | `hunt-<class>` (tự kích hoạt khi nhắc lớp) |
| "Payload nào bypass được [bộ lọc]?" | `security-arsenal` |
| "Kiểm toán hợp đồng thông minh cho [giao thức]" | `web3-audit` (hoặc `meme-coin-audit` cho token) |
| "Tôi nghĩ tôi tìm thấy một lỗi — có nên báo cáo không?" | Chạy `/triage` (quyết định PASS / KILL / DOWNGRADE / CHAIN-REQUIRED) |
| "Sắp chụp màn hình PoC của tôi" | Đọc `evidence-hygiene` trước (che cookie + PII) |
| "Cần làm sạch một tệp HAR trước khi đính kèm" | `evidence-hygiene` §4 (bộ lọc jq) |
| "Đang soạn một báo cáo" | `/report` gọi `report-writing` (+ `bugcrowd-reporting` nếu là Bugcrowd) |
| "Người phân loại đóng với lý do OOS" | Mẫu phản biện OOS ở §4 của `bugcrowd-reporting` |
| "Người phân loại hạ mức độ nghiêm trọng của tôi" | Đoạn đề nghị mức độ nghiêm trọng ở §3 của `bugcrowd-reporting` |
| "Tôi có các phát hiện liên kết — chuỗi chúng thế nào?" | Mẫu tham chiếu chéo chuỗi ở §5 của `bugcrowd-reporting` |
| "Cần làm mới các skill hunt-* bằng báo cáo đã công bố mới hơn" | Chạy `public-skills-builder` (cần khóa API Anthropic + H1) |

---

## 5. Ví dụ hoàn chỉnh — đi qua một đợt kiểm thử đầy đủ

### Bước 1 — Dựng khung

```bash
hunt acme-bb
cd ~/Targets/acme-bb
```

Thao tác này tạo `CLAUDE.md`, `scope.md`, `findings/`, `evidence/`, `submissions.txt`, `notes.md`, `.gitignore`. Mở Claude Code từ thư mục này:

```bash
claude
```

### Bước 2 — Đọc luật chương trình và điền scope.md

Nói với Claude:
> *"Here's the program page text: [paste]. Help me parse the scope and OOS into scope.md."*

Claude kích hoạt `bb-methodology` và đi qua luật chương trình, điền các tài sản trong phạm vi, OOS, khu vực trọng tâm, dải bounty, và luật đợt kiểm thử.

### Bước 3 — Recon

> *"Run a recon pass on `*.acme.com`. I want subdomains, exposed APIs, S3 buckets, and any leaked secrets in JS bundles."*

Claude kích hoạt `offensive-osint` và `web2-recon`. Nếu Burp MCP được kết nối, Claude có thể phát lại các yêu cầu từ phiên trình duyệt của bạn trực tiếp.

### Bước 4 — Săn một lớp cụ thể

> *"I see `/api/users/{id}/orders` in the JS bundle. Going to test for IDOR with two test accounts."*

Claude kích hoạt `hunt-idor`. Nó dẫn qua các mẫu phát hiện, gợi ý payload (đổi phương thức HTTP, bọc mảng, resolver node() của GraphQL), và nhắc bạn kiểm chứng bằng hai tài khoản.

### Bước 5 — Kiểm chứng trước khi soạn

Bạn nghĩ mình có một phát hiện. Trước khi viết bất cứ thứ gì:

```
/triage
```

Hoặc mô tả phát hiện cho Claude. Skill `triage-validation` chạy Cổng 7 Câu Hỏi:

- Q1: Yêu cầu HTTP thật? Cho tôi xem.
- Q2: Tác động được chương trình chấp nhận?
- Q3: Trong phạm vi?
- Q4: Không có giả định chỉ-admin?
- Q5: Không phải đã biết / theo thiết kế?
- Q6: Vượt qua mức "về kỹ thuật là có thể"? (Cho xem dữ liệu nạn nhân thật, không chỉ 200 OK)
- Q7: Không nằm trong danh sách không-bao-giờ-nộp?

Bạn nhận lại **PASS**, **KILL**, **DOWNGRADE**, hoặc **CHAIN REQUIRED**. Nếu KILL — đi tiếp, đừng soạn. (Chỉ riêng bước này hẳn đã tiết kiệm hàng giờ soạn thảo lãng phí trên vô số đợt kiểm thử.)

### Bước 6 — Ghi lại bằng chứng

Trước bất kỳ ảnh chụp màn hình nào, nói với Claude:

> *"I'm about to capture a PoC screenshot of the IDOR. What do I need to redact?"*

Claude kích hoạt `evidence-hygiene`. Bạn nhận giao thức che cookie, quy tắc thanh đen PII, và thứ tự chụp màn hình. Nếu bạn dùng Burp Repeater, Claude nhắc bạn kéo dải phân cách xuống để giấu bảng cookie.

### Bước 7 — Soạn và nộp

```
/report
```

Claude kích hoạt `report-writing` (cho mẫu thân bài) và `bugcrowd-reporting` (cho ánh xạ VRT, đề nghị mức độ nghiêm trọng, phản biện OOS nếu liên quan). Đầu ra là một báo cáo sẵn sàng sao chép-dán.

### Bước 8 — Theo dõi

Khi đã nộp, thêm vào `submissions.txt`:

```
<UUID>  P1  2FA Bypass  ATO via missing step-up on credential-change endpoint
```

Tham chiếu chéo UUID này trong bất kỳ bài nộp chuỗi nào bạn nộp sau.

---

## 6. Thiết lập cho người mới

Nếu một pentester khác muốn sao chép chồng công cụ này, các bước cài đặt nằm trong [INSTALL.vi.md](INSTALL.vi.md). Bản ngắn:

1. Clone repo này
2. Chạy trình cài đặt — `bash scripts/install.sh` (macOS/Linux) hoặc `pwsh ./scripts/install.ps1` (Windows) — cài toàn bộ 85 skill, 16 lệnh, và khung `hunt` trong một bước (dùng `--all` / `-All` hoặc `--antigravity` / `-AntiGravity` cho các harness khác như Google AntiGravity, Codex, hoặc Hermes)
3. Thiết lập Burp MCP (tiện ích BApp Store + `claude mcp add burp ...`)
4. (Tùy chọn) Làm mới các ảnh chụp upstream qua `./scripts/install-community-skills.sh` (macOS/Linux) hoặc `pwsh ./scripts/install-community-skills.ps1` (Windows)
5. (Tùy chọn) Thiết lập công cụ tái tạo skill với khóa API Anthropic + H1

Tổng thời gian thiết lập: ~10 phút gồm cả Burp MCP.

---

## 7. Kỷ luật mà chồng công cụ này thực thi

Ngoài bản thân các skill, chồng công cụ thực thi ba thói quen tách các nhà nghiên cứu bug bounty hiệu quả khỏi sự ồn ào:

1. **Kiểm chứng trước khi soạn.** Cổng 7 Câu Hỏi của `triage-validation` giết các phát hiện yếu trong 30 giây. Nộp một P3 được kiểm chứng kỹ tốt hơn ba P4 nửa vời, và tốt hơn hẳn cho danh tiếng nhà nghiên cứu của bạn.

2. **Che chắn theo mặc định.** `evidence-hygiene` biến việc che chắn thành bước đầu tiên của ghi lại bằng chứng, không phải việc nghĩ tới sau. Mọi ảnh chụp bạn lấy đều an toàn-cookie và an toàn-PII theo phản xạ.

3. **Cụ thể trong báo cáo.** Các mẫu phản biện OOS và đoạn đề nghị mức độ nghiêm trọng của `bugcrowd-reporting` biến một kết quả mặc định P4 thành P3 thường xuyên hơn là không. Người phân loại tôn trọng sự cụ thể; họ tự đóng sự mơ hồ.

Đợt kiểm chứng đã sinh ra chồng công cụ này minh họa cả ba: đợt kiểm thử gốc đã nộp một số phát hiện là "hành vi API quan sát được" mà không có bằng chứng khai thác (hẳn đã bị Q6 giết). Chồng mới hẳn đã bắt được chúng ngay tại cổng.

---

## 8. Hạn chế và vấn đề đã biết

- **`offensive-osint` rất lớn**, ngay cả sau khi tái cấu trúc. 15 tệp tham chiếu nạp theo yêu cầu, nhưng SKILL.md vẫn tiêu tốn ngữ cảnh mỗi lần kích hoạt. Việc tương lai: tách thành các skill con nhỏ hơn nếu ngữ cảnh thành nút thắt.
- **Các skill `hunt-*` theo lớp chồng lấn ở các lớp biên.** Một phát hiện vừa là IDOR vừa là logic nghiệp vụ có thể kích hoạt hai skill. Xử lý được, nhưng đáng biết.
- **`public-skills-builder` còn thô.** Script cần Python 3.10+, có tham chiếu nhánh `master` hardcoded, và đòi `--program` cho truy vấn H1. Các bản vá được ghi trong INSTALL.vi.md.
- **Chưa có skill điều phối đợt kiểm thử.** Theo dõi xuyên phát hiện và quản lý ID bài nộp hiện thủ công qua `submissions.txt`. Ứng viên skill tương lai.

---

## 9. Các vòng lặp đề xuất tiếp theo

Nếu bạn tiếp tục dùng cái này và muốn mở rộng nó:

1. **Bộ nhớ theo từng đợt kiểm thử — ✅ nay đã phát hành (sổ cái autopilot).** Sổ cái autopilot ghi lại các phát hiện đã xác nhận và các phủ định lớp-chết vào `~/.claude/bughunter/memory/` (hostname + URL), và vòng săn tự động có thể bỏ qua các lần gọi agent lãng phí một cách chứng minh được — xác nhận lại một phát hiện đã xác nhận ở một lần chạy trước, hoặc kiểm thử lại một lớp lỗ hổng không bao giờ sinh lời trên một chồng công cụ.
   - **Chọn tham gia (opt-in), tắt theo mặc định — và mặc định không gộp chung gì cả.** `--use-memory` chi phối **cả** việc đọc (các lần bỏ qua) **và** việc ghi (ghi lại xuyên đợt kiểm thử). Một lần chạy mặc định giữ bao phủ đầy đủ **và** không lưu **gì** định danh mục tiêu xuyên các đợt kiểm thử — quan trọng trên công việc khách hàng được ủy quyền. Trạng thái theo từng đợt vẫn sống (và chết) trong `<base>/<name>/`.
     ```bash
     python3 engine/engine.py --scope <engagement>.json --hunt --use-memory
     ```
   - `/autopilot` ánh xạ các chế độ tới nó: `--paranoid` (mặc định) / `--normal` → bộ nhớ **tắt** (bao phủ đầy đủ, không gộp gì); `--quick` / `--yolo` → bộ nhớ **bật** (nhớ lại bền vững + bỏ qua tiết kiệm token).
   - Một lớp chưa từng được săn trên một chồng không bao giờ bị bỏ qua, và mọi lần bỏ qua đều được ghi log — bao phủ không bao giờ bị giảm lặng lẽ. Quản lý kho bằng `/memory-gc`; xem lại lịch sử của một mục tiêu bằng `/pickup <host>` (chỉ được điền trên các lần chạy `--use-memory`).
   - Lợi ích tăng theo mục tiêu lặp lại / chồng công cụ tái diễn; kỳ vọng ít tác động khi khởi động lạnh (chồng mới hoặc dùng một lần).
   - **Thay thế chống rò rỉ — `--use-metrics`.** Muốn học xuyên mục tiêu *mà không* lưu bất kỳ host/URL nào? `--use-metrics` ghi một kho riêng gồm **chỉ các bộ đếm chung** — số lần thử / thành công / chi phí khóa theo chữ ký chồng-công-nghệ + lớp lỗ hổng — và xếp hạng gợi ý lớp theo tỷ lệ trúng quá khứ trong `arsenal.md`. Nó không bao giờ lưu hostname, URL, payload, hay thân bài (đóng chặt — fail closed), không bao giờ tự kích hoạt, và để phạm vi, bộ corroborator, và cổng 7 Câu Hỏi hoàn toàn nắm quyền. An toàn để bật xuyên các khách hàng.
2. **Tích hợp HackerOne MCP — ✅ nay đã phát hành (`mcp/hackerone/`).** Tìm trùng lặp trực tiếp trên các báo cáo đã công bố, thống kê chương trình và phạm vi có cấu trúc trong lúc báo cáo; với `HACKERONE_API_USERNAME` / `HACKERONE_API_TOKEN` được đặt nó cũng đọc các chương trình riêng tư và báo cáo của chính bạn. Thiết lập trong [`mcp/hackerone/README.vi.md`](mcp/hackerone/README.vi.md).
3. **Các skill `hunt-*` chuyên biệt** cho các ngách trả thưởng cao bạn tập trung (vd: `hunt-fintech-graphql`, `hunt-healthcare-fhir`).
4. **Một skill `program-rules-parser`** nhận văn bản chương trình và tạo ra một `scope.md` có cấu trúc tự động.
5. **Skill điều phối đợt kiểm thử** tự cập nhật `submissions.txt` và nổi lên các ứng viên chuỗi.

Đây là những thứ có-thì-tốt. Chồng công cụ hiện tại đã đạt cấp sản xuất nguyên trạng.

---

## 10. Ghi công

Xem [docs/credits.md](docs/credits.md) để biết ghi công đầy đủ.
