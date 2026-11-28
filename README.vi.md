![banner claude-bughunter](assets/banner-v2.svg)

# claude-bughunter

**Ngôn ngữ khác:** [English](README.md)

> Một gói skill Claude khép kín cho công việc săn lỗi và red team bên ngoài · **85 skill** · 16 lệnh slash · **681 mẫu từ các báo cáo lỗ hổng đã công bố** (433 mẫu nay được trích dẫn riêng lẻ và có thể kiểm chứng) trải trên 24 lớp lỗ hổng cốt lõi · ma trận tấn công danh tính doanh nghiệp + hạ tầng · khung thư mục cho đợt kiểm thử · tích hợp Burp MCP · đã kiểm chứng qua thực chiến trong các đợt red team và săn lỗi được ủy quyền, cùng các nền tảng luyện tập công khai (DVWA, OWASP Juice Shop, Hacker101, testphp.vulnweb.com).

Được xây dựng bởi **[Sachin Sharma](https://www.linkedin.com/in/sachinsharma8080/)** — Nghiên cứu Bug Hunting & Bảo mật GenAI.

<p align="center">
  <sub>ĐƯỢC TÀI TRỢ BỞI</sub>
  <br/>
  <br/>
  <a href="https://www.apismart.ai/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/sponsors/apismart-dark.png">
      <img alt="ApiSmart" src="assets/sponsors/apismart-light.png" height="28" align="middle">
    </picture>
  </a>
  &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;
  <a href="https://threatwatch360.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/sponsors/tw360-badge-dark.svg">
      <img alt="ThreatWatch360" src="assets/sponsors/tw360-badge-light.svg" height="26" align="middle">
    </picture>
  </a>
</p>

---

## Đây là gì?

`claude-bughunter` là một gói skill cài-thả-vào (drop-in) cho [hệ thống skill của Claude Code](https://docs.claude.com/en/docs/claude-code/skills). Cài một lần và Claude Code không còn là chatbot nữa mà bắt đầu hành xử như một nhà nghiên cứu săn lỗi cấp cao hoặc người vận hành red team: nó biết các kỹ thuật, các mẫu chuỗi khai thác, các ánh xạ VRT, các chuỗi CVE theo nền tảng, và kỷ luật vệ sinh bằng chứng — và nó luôn ở trong phạm vi.

Bốn lớp xếp chồng:

- **Tư duy** — `bb-methodology` + `redteam-mindset`: quy trình 5 giai đoạn phi tuyến tính, khung tư duy phản biện, và kỷ luật của người vận hành red team.
- **Săn ứng dụng web** — 58 skill `hunt-*` được chắt lọc từ 681 báo cáo HackerOne đã công bố: mẫu phát hiện theo từng lớp lỗ hổng, payload, bảng bypass, và mẫu chuỗi khai thác.
- **Đánh vành đai** — các chuỗi tấn công nền tảng doanh nghiệp (M365/Entra, Okta, vCenter, thiết bị SSL-VPN, SharePoint, cloud IAM): các chuỗi CVE hiện hành 2024–2026 + leo thang sau khi có thông tin xác thực.
- **Bàn giao** — `triage-validation` + báo cáo + `evidence-hygiene`: Cổng 7 Câu Hỏi, mức độ nghiêm trọng theo VRT, mẫu phản biện ngoài phạm vi (OOS), che thông tin cá nhân (PII), và sản phẩm bàn giao red team.

Tất cả được kích hoạt tự động theo chủ đề — mô tả thứ bạn đang kiểm thử bằng ngôn ngữ tự nhiên và skill phù hợp sẽ nạp. Không cần gọi tên.

---

## Bắt đầu nhanh

**Lựa chọn A — cài dưới dạng plugin Claude Code (khuyến nghị).** Từ bên trong Claude Code:

```text
/plugin marketplace add elementalsouls/Claude-BugHunter
/plugin install claude-bughunter@elementalsouls
```

Toàn bộ 85 skill + 16 lệnh nạp trong namespace `claude-bughunter:` và cập nhật khi bạn nâng phiên bản plugin — không có tệp nào bị sao chép vào `~/.claude/`.

**Tài khoản HackerOne là không bắt buộc.** Quá trình cài đặt sẽ hỏi tên người dùng và token API HackerOne. Chúng chỉ giúp HackerOne MCP đọc các chương trình riêng tư và báo cáo của chính bạn; cứ để trống cả hai nếu bạn không cần. Mọi skill, lệnh và các công cụ công khai của MCP (tìm báo cáo trùng lặp, phạm vi chương trình) đều hoạt động mà không cần chúng.

**Lựa chọn B — cài bằng sao chép (không có hệ thống plugin / muốn ghim vào một bản clone):**

```bash
git clone https://github.com/elementalsouls/Claude-BugHunter.git
cd Claude-BugHunter
```

```bash
# macOS / Linux
bash scripts/install.sh

# Windows (PowerShell)
pwsh ./scripts/install.ps1
```

Cả hai đều sao chép các skill + lệnh vào `~/.claude/` (macOS/Linux) hoặc `%USERPROFILE%\.claude\` (Windows) và kết nối công cụ tạo khung đợt kiểm thử `hunt`.

**Mỗi đường cài đặt cho bạn những gì:**

| Đường | 85 skill + 16 lệnh slash | CLI `cbh` | Công cụ tạo khung `hunt` |
|---|---|---|---|
| **A — plugin** | ✅ trong namespace `claude-bughunter:` | ➕ `pipx install` riêng | ❌ chỉ có trong bản clone |
| **B — cài sao chép** | ✅ sao chép vào `~/.claude/` | ✅ từ bản clone | ✅ từ bản clone |

Plugin là đường nhanh nhất tới các skill + lệnh slash. Công cụ chạy độc lập trên terminal
`cbh` cài riêng — `pipx install claude-bughunter` (hoặc `pipx install git+https://github.com/elementalsouls/Claude-BugHunter` để lấy đầu nhánh main)
— nên người dùng plugin có thể thêm nó mà không cần clone toàn bộ (xem [CLI `cbh`](docs/cbh-cli.md)).
Công cụ tạo khung đợt kiểm thử `hunt` đi kèm bản clone (Lựa chọn B).

Chỉ vậy thôi. Mở Claude Code và mô tả thứ bạn đang kiểm thử bằng ngôn ngữ tự nhiên — skill đúng sẽ tự nạp, không cần gọi tên:

```text
> Testing acme.com — an in-scope HackerOne target. Run recon and rank the surface.

  ⟳ loading skills: web2-recon, offensive-osint, bb-methodology …
    → subdomain enum (subfinder + crt.sh) … 47 hosts
    → live hosts (httpx) … 12 · tech fingerprint … 6 distinct stacks
    → ranked surface: api.acme.com (GraphQL, introspection ON)  ← start here
                      auth.acme.com (OAuth, SSO)               ← hunt-oauth

  Next: want me to probe the GraphQL introspection + OAuth redirect_uri?
```

→ Đầy đủ: [Hướng dẫn cài đặt](INSTALL.vi.md) · [Hướng dẫn sử dụng](USAGE.vi.md) · [danh mục skill có thể tìm kiếm](docs/skills.md).

> Khối trên là bản ghi minh họa. Để ghi lại demo thật từ phiên làm việc của chính bạn: `asciinema rec demo.cast` → tải lên [asciinema.org](https://asciinema.org) và gắn badge vào đây.

---

## Chạy trên nhiều harness agent

![Một bản cài, nhiều harness agent — Claude Code, OpenCode, Codex CLI, Hermes Agent, Google AntiGravity](assets/harness-routing.svg)

Các skill là [Agent Skills](https://docs.claude.com/en/docs/claude-code/skills) thuần túy — cùng định dạng `SKILL.md` mà **Claude Code · OpenCode · OpenAI Codex CLI · Hermes Agent · Google AntiGravity** đều nạp được. Một lệnh cài chúng ở mọi nơi:

```bash
# macOS / Linux
bash scripts/install.sh --all --burp-mcp

# Windows (PowerShell)
pwsh ./scripts/install.ps1 -All -BurpMcp
```

| Harness | Thư mục skill đích | Cờ |
|---|---|---|
| **Claude Code** (mặc định) | `~/.claude/skills/` | *(mặc định)* |
| **OpenCode** | đọc `~/.claude/skills/` & `~/.agents/skills/` | *(mặc định)* / `--agents` |
| **OpenAI Codex CLI** | `~/.agents/skills/` | `--agents` |
| **Hermes Agent** | `~/.hermes/skills/` | `--hermes` |
| **Google AntiGravity** | `~/.gemini/config/skills/` | `--antigravity` |

`--all` (`-All`) phát hiện các harness đã cài và sao chép skill tới đường dẫn của từng harness (`~/.claude/skills`, `~/.agents/skills`, `~/.hermes/skills`, `~/.gemini/config/skills`); `--burp-mcp` (`-BurpMcp`) kết nối máy chủ Burp MCP vào từng harness. Toàn bộ lớp *kiến thức* chuyển được sang cả năm harness — các lệnh slash và engine `/hunt` theo thiết kế chỉ dành cho Claude Code.

→ [Hướng dẫn đa harness](docs/multi-harness.md)

---

## Lịch sử sao

<a href="https://github.com/elementalsouls/Claude-BugHunter/stargazers">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="assets/star-history-dark.svg" />
   <source media="(prefers-color-scheme: light)" srcset="assets/star-history-light.svg" />
   <img alt="Biểu đồ lịch sử sao của Claude-BugHunter" src="assets/star-history-light.svg" width="840" />
 </picture>
</a>

<sub>Biểu đồ tự lưu trữ — tạo lại bằng `python3 scripts/gen_star_history.py` (cần `gh auth login`).
Tự làm mới mỗi ngày qua `.github/workflows/star-history.yml`.</sub>

---


## Phạm vi — gói này dùng để làm gì, và không dùng để làm gì

Gói này bao phủ **bề mặt tấn công bên ngoài** — mọi thứ chạm tới được từ internet mà không cần xâm nhập một điểm cuối nội bộ trước.

### Trong phạm vi

- **Săn lỗi nhận thưởng (bug bounty)** — ứng dụng web, API, SaaS, GraphQL, OAuth, JWT, tải tệp lên, IDOR, SSRF, chuỗi RCE
- **Kiểm thử xâm nhập ứng dụng web (pentest)** — toàn bộ lớp lỗi theo ánh xạ OWASP qua các skill hunt-* + quy tắc kỷ luật
- **Đợt red team bên ngoài** — truy cập ban đầu vào tài sản doanh nghiệp hướng ra internet: M365 / Entra ID, Okta-as-IdP, SharePoint tại chỗ (ToolShell + SOAP cũ), VMware vCenter / Workspace ONE, thiết bị SSL VPN (Cisco / Fortinet / Citrix / Palo Alto / Pulse / SonicWall / F5), red team APK Android, trinh sát chuỗi cung ứng
- **Cấu hình cloud sai + leo thang sau khi có thông tin xác thực** — S3 công khai, chuỗi IMDS, STS AssumeRole, confused-deputy xuyên tài khoản
- **Trinh sát + OSINT** — liệt kê tên miền con, ánh xạ hạ tầng danh tính, certificate transparency, phân tích JS, quét bí mật
- **Báo cáo** — H1, Bugcrowd (theo VRT), Intigriti, Immunefi, cùng định dạng bàn giao red team hướng tới khách hàng

### Ngoài phạm vi (chủ đích — không phải thiếu sót, mà là quyết định thiết kế)

- **Tấn công Active Directory nội bộ** — BloodHound, Kerberoasting, ASREProast, DCSync, Pass-the-Hash, lạm dụng AD CS, ntlmrelayx, Responder, PetitPotam, v.v. Hồ sơ rủi ro vận hành khác hẳn; cần công cụ và phán đoán khác. **Thuộc gói tương lai, không phải gói này.**
- **Framework C2** — kỹ thuật Cobalt Strike, Sliver, Mythic, Havoc, BRC4. Ngoài phạm vi của mô hình đợt kiểm thử chỉ-bên-ngoài.
- **Hậu khai thác / duy trì hiện diện / di chuyển ngang** — trích xuất LSASS bằng Mimikatz/comsvcs, vé vàng/bạc (golden/silver ticket), mạo danh named-pipe, duy trì hiện diện (registry, tác vụ hẹn giờ, sự kiện WMI, chiếm COM), đánh cắp token. Những việc này bắt đầu sau khi vành đai đã vỡ — lãnh địa của gói khác.
- **Né tránh phát hiện** — bypass AMSI, vá ETW, bypass AV/EDR. Gắn với kỹ thuật C2 ở trên.
- **Pentest iOS / phần cứng / RF / ICS** — ngoài phạm vi theo thiết kế.
- **Khai thác nhị phân / pwn kernel / nội bộ trình duyệt** — một vũ trụ skill khác.

Nếu bạn vận hành một đội red team nội bộ có cả chuỗi chiếm quyền domain qua Kerberos hay di chuyển ngang, **gói này sẽ không giúp được bạn ở những giai đoạn đó** — và chúng tôi thà nói thẳng từ đầu còn hơn để bạn phát hiện giữa đợt kiểm thử. Việc bàn giao từ bề mặt bên ngoài sang công cụ red team nội bộ (Impacket, NetExec, CrackMapExec, Rubeus, Certify, BloodHound) cố ý nằm ngoài phạm vi của chúng tôi. **Khả năng bao phủ AD nội bộ và hậu khai thác có thể sẽ đến trong một bản cập nhật tương lai.**

---

## Có gì bên trong

**85 skill**, tự nạp theo chủ đề — không cần gọi tên. Bao phủ khắp bề mặt tấn công bên ngoài:

| Hạng mục | # | Ví dụ |
|---|---|---|
| Săn — các lớp lỗ hổng ứng dụng web | 58 | XSS, SQLi, SSRF, IDOR, LFI, SSTI, XXE, CSRF, CORS, open-redirect, SharePoint, ASP.NET/NTLM |
| Tấn công nền tảng doanh nghiệp ★ | 10 | M365/Entra, Okta, cloud-IAM-deep, vCenter, VPN doanh nghiệp, pipeline red team APK/iOS, trinh sát chuỗi cung ứng |
| Báo cáo & kiểm chứng | 7 | triage-validation, evidence-hygiene, report-writing, bugcrowd-reporting |
| Trinh sát & OSINT | 5 | web2-recon, offensive-osint, osint-methodology, recon-scope-triage |
| Phương pháp luận & tư duy | 5 | bb-methodology, bug-bounty, redteam-mindset, bb-local-toolkit |

Danh mục đầy đủ có thể tìm kiếm → **[docs/skills.md](docs/skills.md)**. Còn đi kèm **16 lệnh slash** (`/hunt`, `/recon`, `/report`, …) và một **engine đợt kiểm thử** xác định (`engine/`) chuyên ánh xạ bề mặt tấn công của mục tiêu và định tuyến mỗi phát hiện tới skill xử lý nó.

---

## Cách hoạt động

Một quy trình 6 giai đoạn, phi tuyến tính — **trinh sát → ánh xạ & xếp hạng → săn → kiểm chứng → báo cáo** — với phạm vi được thực thi bằng mã và một **Cổng 7 Câu Hỏi** trước khi bất cứ thứ gì được nộp. Hai cách điều khiển:

- **Ngôn ngữ tự nhiên** — mô tả thứ bạn đang kiểm thử và skill liên quan tự nạp.
- **Khung `/hunt` + CLI `cbh`** — cấu trúc thư mục đợt kiểm thử, trạng thái, và điều phối.

→ [Hướng dẫn sử dụng & ví dụ hoàn chỉnh](USAGE.vi.md) · [Kiến trúc 6 giai đoạn & bản đồ skill-theo-giai đoạn](docs/architecture.md) · [CLI `cbh`](docs/cbh-cli.md)

---
## Ủy quyền

Các skill này dành cho tài sản bạn **sở hữu** hoặc có **ủy quyền bằng văn bản để đánh giá** (tài sản trong phạm vi bug bounty, thư cam kết đợt pentest, thử thách CTF, hạ tầng của chính bạn).

Các skill gồm những cổng kiểm chứng tự kích hoạt khi bạn chĩa Claude vào mục tiêu bên thứ ba chưa được xác minh — Cổng 7 Câu Hỏi của `triage-validation` hỏi rõ tài sản có trong phạm vi không (Q3) và có nằm trong danh sách tác động được chương trình chấp nhận không (Q2). Skill `bugcrowd-reporting` gồm kỷ luật vệ sinh phía nhà nghiên cứu (bí danh Bugcrowdninja, khôi phục trạng thái tài khoản, tư thế người kiểm thử thân thiện) để báo hiệu việc kiểm thử hợp pháp, được ủy quyền tới đội chống gian lận của mục tiêu.

Gói này **loại trừ** một cách rõ ràng: vũ khí hóa 0-day chống lại mục tiêu không được ủy quyền, công cụ hậu khai thác, phát triển mã độc, hạ tầng nhắm mục tiêu hàng loạt. Xem [`SECURITY.md`](SECURITY.md) để biết lập trường đầy đủ.

> **Lưu ý — biện pháp bảo vệ an ninh mạng thời gian thực của Anthropic.** Các mô hình của Anthropic áp dụng biện pháp bảo vệ thời gian thực **chặn "khai thác lỗ hổng hoặc phát triển công cụ bảo mật tấn công" theo mặc định** — nên ngay cả công việc *được ủy quyền, trong phạm vi* cũng có thể chạm một lời từ chối không phải do gói này gây ra. Nếu bạn làm bảo mật tấn công được ủy quyền (pentest / bug bounty / red team), hãy ghi danh vào **[Chương trình Xác minh An ninh mạng (CVP)](https://claude.com/form/cyber-use-case)** miễn phí, theo đơn đăng ký của Anthropic để được điều chỉnh biện pháp bảo vệ cho công việc lưỡng dụng hợp pháp. (Trích xuất dữ liệu hàng loạt và phát triển ransomware vẫn bị cấm và *không* điều chỉnh được.) Chi tiết: [Anthropic — real-time cyber safeguards](https://support.claude.com/en/articles/14604842-real-time-cyber-safeguards-on-claude).

### Vì sao mô hình của bạn đổi giữa phiên

Tách biệt với các lời từ chối, và dễ bỏ qua. Trên **Opus 5**, một tập hẹp các yêu cầu an ninh mạng rủi ro cao hơn —
Anthropic nêu tên *tạo mã khai thác*, *quét lỗ hổng dựa trên nhị phân* và *kiểm thử xâm nhập* —
**quay lui về Opus 4.8** thay vì bị từ chối. Bạn nhận được một thông báo và câu trả lời được gắn nhãn
theo mô hình đã trả lời, nhưng trong một phiên agent dài điều đó dễ trôi qua, nên nó có thể trông như
Opus 5 lặng lẽ kém đi. Xem [vì sao Claude đổi mô hình](https://support.claude.com/en/articles/16049681-why-claude-switched-models-in-your-conversation-with-opus-5).

Việc cần làm tùy thuộc vào bạn thực sự đang làm gì:

| Tình huống | Điều gì giúp ích |
|---|---|
| **Kiểm toán mã của chính bạn** — rà soát một repo bạn sở hữu để tìm khiếm khuyết | Hãy nói rõ. "Rà soát phòng thủ repo của tôi", "kiểm tra cái này theo OWASP Top 10", "tái cấu trúc an toàn để khắc phục" mô tả công việc một cách chính xác và đọc như hoạt động khắc phục. Đây không phải cách lách; công việc đó thực sự mang tính phòng thủ. |
| **Công việc tấn công được ủy quyền** — đợt kiểm thử trực tiếp, PoC cho một bài nộp bounty | Đây là mục đích của gói này, và con đường được hỗ trợ là [CVP](https://claude.com/form/cyber-use-case). Đừng diễn đạt lại một đợt kiểm thử tấn công cho giống phòng thủ để qua mặt bộ phân loại — hãy ghi danh thay vào đó. |
| **Bạn chỉ muốn tắt việc đổi mô hình** | Settings → Capabilities tắt tính năng tự động đổi mô hình. |

`/hunt` nêu khung đợt kiểm thử (được ủy quyền, giới hạn phạm vi, phát hiện có thể khắc phục) ngay ở lượt đầu tiên
vì lý do chính xác này — ngữ cảnh đợt kiểm thử cần nằm trong phiên một cách rõ ràng, không phải ngầm hiểu.

---

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [`README.vi.md`](README.vi.md) | Tệp này — tổng quan, bắt đầu nhanh, phạm vi, tóm tắt skill |
| [`INSTALL.vi.md`](INSTALL.vi.md) | Cài đặt đầy đủ với tích hợp Burp MCP và công cụ tái tạo skill tùy chọn |
| [`USAGE.vi.md`](USAGE.vi.md) | Hướng dẫn quy trình · cây quyết định · ví dụ đợt kiểm thử hoàn chỉnh |
| [`docs/architecture.md`](docs/architecture.md) | Kiến trúc 6 giai đoạn · ánh xạ skill-tới-giai đoạn · cấu thành đợt kiểm thử |
| [`docs/cbh-cli.md`](docs/cbh-cli.md) | CLI `cbh` — công cụ chạy gốc điều phối recon + classify + triage + report |
| [`docs/cve-coverage.md`](docs/cve-coverage.md) | Ảnh chụp bao phủ CISA KEV — làm mới hằng tuần qua mẫu workflow tại `docs/automation/cve-refresh.yml.template` |
| [`docs/credits.md`](docs/credits.md) | Ghi công đầy đủ: 43 skill gốc + 8 skill mượn từ upstream |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Hướng dẫn PR · tiêu chuẩn chất lượng skill · phạm vi |
| [`SECURITY.md`](SECURITY.md) | Lập trường sử dụng được ủy quyền · công bố có trách nhiệm · những gì bị loại trừ |
| [`LICENSE`](LICENSE) | MIT |
| [`NOTICE`](NOTICE) | Ghi công skill upstream · ghi chú không tái phân phối |
| [`LICENSE-CONTENT`](LICENSE-CONTENT) | CC BY 4.0 (phương pháp luận skill, wordlist, tài liệu) |

---

## Vì sao có gói này

Hầu hết các thiết lập Claude cho săn lỗi hoặc quá chung chung (một prompt "bảo mật" khổng lồ) hoặc quá rời rạc (bạn bookmark 30 báo cáo đã công bố và đọc lại mỗi đợt kiểm thử). Cả hai đều không mở rộng nổi qua mục tiêu thứ hai.

Gói này được xây dựng và kiểm chứng qua các đợt kiểm thử được ủy quyền, những đợt đã phơi bày các khoảng trống năng lực khác nhau:

**Đợt săn lỗi nhận thưởng** — phơi bày bốn khoảng trống mà một chồng 3 skill khởi điểm không khép nổi:

1. **Không có kỷ luật giả thuyết** — bản nháp viết trước khi kiểm chứng → tốn hàng giờ, làm tổn hại tỷ lệ hợp lệ
2. **Không có chiến thuật báo cáo theo chương trình** — mặc định VRT tự hạ các phát hiện xứng P3 xuống P4
3. **Không có điều phối đợt kiểm thử** — phát hiện, bằng chứng, và ID bài nộp nằm rải rác khắp các thư mục
4. **Không có vệ sinh bằng chứng** — ảnh chụp màn hình làm lộ cookie và PII của nạn nhân

**Đợt red team bên ngoài** — phơi bày thêm năm khoảng trống mà mặc định bug bounty làm tệ hơn:

1. **Mặc định bảo thủ rút lại các phát hiện thật** — tư duy WAPT dừng kiểm thử sớm trên các mục tiêu có phòng thủ, nơi sự tiếp tục kiểu red team hẳn đã phơi bày chuỗi bypass → `redteam-mindset`
2. **Không có nhận thức tình huống giữa đợt** — SOC của khách hàng vá một SQLi đã xác nhận trong vòng 30 phút; một kẻ tấn công bên ngoài khóa 14 tài khoản trong một phiên kiểm thử trực tiếp — cả hai đều vô hình nếu không có phương pháp phát hiện rõ ràng → `mid-engagement-ir-detection`
3. **Không có chuỗi tấn công nền tảng doanh nghiệp** — M365 + Entra ID, SharePoint tại chỗ, Cisco SSL VPN, vCenter, và 7 APK Android đều cần kiến thức CVE hiện hành 2024-2026 và kỹ thuật riêng theo nền tảng → `m365-entra-attack`, `okta-attack`, `hunt-sharepoint`, `hunt-aspnet`, `hunt-ntlm-info`, `vmware-vcenter-attack`, `enterprise-vpn-attack`, `apk-redteam-pipeline`
4. **Không có định dạng bàn giao hướng tới khách hàng** — mẫu báo cáo bug bounty không vừa với red team doanh nghiệp, nơi đầu ra là một tệp MD + DOCX trên 50KB với ảnh chụp màn hình nhúng → `redteam-report-template`
5. **Không có mô hình leo thang sau thông tin xác thực** — khi recon cho ra thông tin xác thực (khóa AWS, JWT, JSON GCP), không rõ chúng cấp quyền gì hoặc leo thang thế nào → `cloud-iam-deep`

Các skill `hunt-*` theo lớp xử lý khoảng trống số không (*"tôi nên tìm gì trong ứng dụng web"*) — 24 skill gốc hệ thống hóa các mẫu từ 681 báo cáo HackerOne đã công bố, với hơn 20 skill khung/bề mặt do cộng đồng bổ sung trong đợt mở rộng v3 — Claude biết các mẫu chuỗi thật mà những người phân loại thật đã trả tiền, chứ không phải OWASP Top 10 trừu tượng. Các lớp nền tảng doanh nghiệp và kỹ thuật red team xử lý những gì bug bounty đơn thuần không làm được: các đợt red team bên ngoài chống lại mục tiêu doanh nghiệp có giám sát.

---

## Lộ trình

- [x] Tích hợp HackerOne MCP — [`mcp/hackerone/`](mcp/hackerone/README.vi.md): tìm báo cáo đã công bố trùng lặp, thống kê chương trình và phạm vi; chế độ đăng nhập tùy chọn cho chương trình riêng tư và báo cáo của chính bạn
- [ ] Lớp bộ nhớ theo từng đợt kiểm thử — nhớ lại mẫu xuyên các mục tiêu
- [x] Skill săn theo ngành — `hunt-fintech-graphql` đã phát hành; `hunt-healthcare-fhir`, `hunt-gov-compliance` còn mở
- [x] Công cụ nhập phạm vi chương trình — `cbh scope import` dựng `scope.md` từ phạm vi đã công bố của một chương trình (HackerOne, Bugcrowd, Intigriti, YesWeHack qua [bounty-targets-data](https://github.com/arkadiyt/bounty-targets-data); đầu ra HackerOne MCP cho chương trình riêng tư; hoặc văn bản chương trình dán vào), đóng chặt (fail closed) trước mọi thứ mơ hồ — xem [CLI `cbh`](docs/cbh-cli.md)
- [ ] Làm mới các skill `hunt-*` bằng báo cáo đã công bố mới hơn (chạy lại `public-skills-builder`)
- [ ] Thêm skill nền tảng doanh nghiệp — `citrix-netscaler-deep`, `f5-bigip-attack`, `ad-cs-attack` (Active Directory Certificate Services)
- [ ] Làm mới ma trận CVE VPN doanh nghiệp hằng quý để theo các khuyến cáo 2026
- [ ] Cập nhật SVG kiến trúc để gồm lớp nền tảng doanh nghiệp 7 skill

---

## Nhà tài trợ

<p align="center">
  <a href="https://www.apismart.ai/"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/sponsors/apismart-dark.png">
    <img alt="ApiSmart" src="assets/sponsors/apismart-light.png" width="210">
  </picture></a>
</p>

**[ApiSmart](https://www.apismart.ai/)** hợp nhất các mô hình LLM, hình ảnh và video hàng đầu qua một API tương thích OpenAI. Dùng một khóa để chuyển mô hình, đơn giản hóa thanh toán, và cải thiện độ tin cậy bằng chuyển đổi dự phòng tự động (failover).

<p align="center">
  <a href="https://threatwatch360.com"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/sponsors/tw360-dark.svg">
    <img alt="ThreatWatch360" src="assets/sponsors/tw360-light.svg" width="430">
  </picture></a>
</p>

**[ThreatWatch360](https://threatwatch360.com)** là một nền tảng bảo mật tấn công vận hành bằng AI: Quản lý Bề mặt Tấn công (Attack Surface Management) liên tục, kiểm thử xâm nhập có AI hỗ trợ, bảo vệ thương hiệu, giám sát dark-web, và Tình báo Mối đe dọa Mạng (Cyber Threat Intelligence) trong một nền tảng. Các phát hiện đã kiểm chứng kèm bằng chứng khai thác (proof-of-concept) và ưu tiên theo tác động kinh doanh — tín hiệu thay vì mệt mỏi vì cảnh báo.


---

## Giới thiệu

Kỹ thuật vận hành thực chiến tích lũy qua các đợt săn lỗi nhận thưởng và pentest được ủy quyền, được hệ thống hóa thành các skill Claude. Không phụ thuộc nền tảng — cắm vào bất kỳ quy trình đợt kiểm thử nào bạn đang dùng, hoặc không dùng quy trình nào cũng được.

**Tác giả:** [ElementalSoul](https://github.com/elementalsouls) · Nghiên cứu Bảo mật GenAI

**Dự án chị em:** [Claude-OSINT](https://github.com/elementalsouls/Claude-OSINT) — các skill cặp đôi cho giai đoạn recon mà gói này tiếp nối. Hai skill recon của nó (`offensive-osint`, `osint-methodology`) được **bảo trì chính thức tại đây** và tái xuất sang đó, nên hai bên giống hệt nhau từng byte. **Cài cả hai là an toàn:** trình cài đặt của mỗi gói (`install.sh` trên macOS/Linux, `install.ps1` trên Windows) ghi lại một manifest, script bỏ qua việc sao chép lại một skill giống hệt, và `--uninstall` giữ lại bất kỳ skill nào gói còn lại vẫn sở hữu — gỡ một gói không bao giờ làm hỏng gói kia.

**Nền tảng mượn (vendored):** [shuvonsec/claude-bug-bounty](https://github.com/shuvonsec/claude-bug-bounty) — phương pháp luận, kiểm chứng, báo cáo, thư viện payload (8 trong 85 skill + 16 lệnh slash)

**Công cụ sinh dùng (không mượn):** [shuvonsec/public-skills-builder](https://github.com/shuvonsec/public-skills-builder) — dùng để dựng khung các skill theo lớp từ báo cáo H1 đã công bố

**Nguồn cảm hứng:**
- [archangel / douglasday](https://hackerone.com/) — thợ săn top-10 H1; mẫu skill theo lớp
- [Trail of Bits — `trailofbits/skills`](https://github.com/trailofbits/skills) — kỷ luật viết skill
- [SecSkills — `trilwu/secskills`](https://github.com/trilwu/secskills) — mẫu subagent

**Kho công cụ:**
- [PortSwigger Burp Suite + tiện ích mở rộng MCP Server](https://portswigger.net/burp)
- [ProjectDiscovery](https://github.com/projectdiscovery) — subfinder · dnsx · httpx · katana · nuclei
- [SecLists](https://github.com/danielmiessler/SecLists) · [Assetnote Wordlists](https://wordlists.assetnote.io/)

## Giấy phép

Dự án này dùng giấy phép kép:

- **Mã** (trình trợ giúp Python, script shell) — [MIT](LICENSE).
- **Nội dung** (phương pháp luận skill, wordlist, danh mục regex, thang mức độ nghiêm trọng, tài liệu) — [Creative Commons Attribution 4.0 International](LICENSE-CONTENT) (CC BY 4.0).

Nói chính xác về ranh giới: **các tệp nguồn `*.py`, `*.sh` và tương tự là MIT; tài liệu `*.md`, wordlist, danh mục regex và thang đánh giá là CC BY 4.0.**

Tái sử dụng nội dung tự do — kể cả thương mại — miễn là bạn ghi công **Sachin Sharma / Claude-BugHunter** và liên kết về repo này. Xem [`NOTICE`](NOTICE) để biết ghi công các skill upstream.

---

> *"Trao cho Claude skill đúng và nó ngừng là một chatbot. Nó trở thành một operator."*
