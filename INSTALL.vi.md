# Hướng dẫn cài đặt

**Ngôn ngữ khác:** [English](INSTALL.md)

Thiết lập từng bước cho gói skill Claude-BugHunter.

## Điều kiện tiên quyết

- **Claude Code** — cài từ https://claude.ai/download
- **macOS, Linux, hoặc Windows** — macOS/Linux dùng trình cài đặt bash; Windows dùng trình cài đặt PowerShell gốc
- **Python 3.9+** — cho công cụ chạy CLI `cbh`

### Tùy chọn (khuyến nghị nhưng không bắt buộc)

- **Burp Suite** Professional hoặc Community — https://portswigger.net/burp. `cbh --burp` định tuyến lưu lượng qua proxy của Burp. Không có Burp, CLI chạy ở chế độ chỉ-curl và mọi thứ vẫn hoạt động.
- **Burp MCP Server** (tiện ích mở rộng trên BApp Store) — bổ sung khả năng săn lỗi qua hội thoại trong Claude Code. Lớp tùy chọn trên Burp Pro. Bỏ qua nếu bạn không có Burp.
- **`subfinder`** (ProjectDiscovery) — cải thiện liệt kê tên miền con thụ động. Không có nó, `cbh recon` lùi về chỉ dùng crt.sh.
- **Java** — bắt buộc cho Burp MCP nếu bạn cài nó.

### Chọn chế độ vận hành

| Chế độ | Bạn cần | Phù hợp nhất cho |
|---|---|---|
| **Chỉ-curl** | Chỉ Python 3.9+ | Săn nhanh, tự động hóa bằng script, không GUI |
| **Proxy Burp** (`cbh --burp`) | Thêm Burp Suite Pro/Community | Toàn bộ lưu lượng `cbh` được ghi trong Burp; một cú nhấp tới Repeater |
| **Burp MCP** (hội thoại) | Burp Pro + tiện ích MCP + thiết lập MCP trong Claude Code | Quy trình do LLM dẫn dắt tối đa bên trong Claude Code |

Cả ba chế độ đều được hỗ trợ chính thức. Các skill + CLI hoạt động giống hệt nhau ở cả ba — bạn chọn theo những gì đã cài và cách bạn thích làm việc.

## Bước 1 — Clone repo này

```bash
# macOS / Linux
mkdir -p ~/security-research && cd ~/security-research

# Windows (PowerShell)
New-Item -ItemType Directory -Force -Path "$HOME\security-research"
cd "$HOME\security-research"

# both
git clone https://github.com/elementalsouls/Claude-BugHunter.git
cd Claude-BugHunter
```

## Bước 2 — Chạy trình cài đặt

```bash
# macOS / Linux
bash scripts/install.sh

# Windows (PowerShell)
pwsh ./scripts/install.ps1
```

> Repo đi kèm một `.gitattributes` ép kết thúc dòng LF cho các script shell và
> PowerShell, nên một **bản clone mới cài đặt sạch** trên mọi nền tảng. Nếu bạn
> có một bản checkout **hiện hữu** đã dính CRLF (clone trước khi có
> `.gitattributes` này), một script bị hỏng vì CRLF sẽ dừng với `syntax error` trước khi
> nó kịp chạy và không thể tự sửa. Cách sửa an toàn là **clone vào một thư mục mới** và
> giữ bản checkout cũ cho tới khi bạn đã sao lưu hoặc di chuyển mọi thay đổi cục bộ. Tránh
> dùng `git add --renormalize . && git checkout .` để sửa ở đây: `git checkout .`
> sẽ hủy các thay đổi chưa commit trong cây làm việc, và `--renormalize` stage mọi tệp
> được theo dõi — chỉ dùng nó trên một cây làm việc sạch mà bạn đã commit hoặc stash trước.

Thao tác này sao chép:
- Toàn bộ 85 skill → `~/.claude/skills/` (macOS/Linux) hoặc `%USERPROFILE%\.claude\skills\` (Windows)
- Toàn bộ 16 lệnh slash → `~/.claude/commands/`
- Công cụ tạo khung `hunt` → `~/.claude/scripts/hunt.sh` (được source từ `.zshrc`/`.bashrc` của bạn) trên macOS/Linux, hoặc `~\.claude\scripts\hunt.ps1` (được dot-source từ `$PROFILE` PowerShell của bạn) trên Windows

Các skill hiện hữu trùng tên được sao lưu vào `~/.claude/install-backups/<timestamp>/` — **nằm ngoài** các thư mục skills/commands, nên bản sao lưu không bao giờ nạp như skill trùng lặp. Chạy lại không phá hủy gì.

### Chạy trên các harness khác (OpenCode · Codex · Hermes · Google AntiGravity)

Các skill là Agent Skills thuần túy, nên chúng cũng chạy ngoài Claude Code:

```bash
# macOS / Linux
./scripts/install.sh --all          # also installs to ~/.agents/skills (Codex/OpenCode), ~/.hermes/skills (Hermes), and ~/.gemini/config/skills (AntiGravity)
./scripts/install.sh --agents       # just Codex + OpenCode
./scripts/install.sh --hermes       # just Hermes
./scripts/install.sh --antigravity  # just Google AntiGravity
./scripts/install.sh --agents --burp-mcp   # also wire your Burp MCP into those harnesses
```

```powershell
# Windows (PowerShell)
pwsh ./scripts/install.ps1 -All          # Codex + OpenCode + Hermes + Google AntiGravity
pwsh ./scripts/install.ps1 -Agents       # just Codex + OpenCode
pwsh ./scripts/install.ps1 -Hermes       # just Hermes
pwsh ./scripts/install.ps1 -AntiGravity  # just Google AntiGravity
pwsh ./scripts/install.ps1 -Agents -BurpMcp   # also wire your Burp MCP into those harnesses
```

Lệnh slash, chợ plugin, và engine `/hunt` chỉ dành cho Claude Code; các harness khác nhận kiến thức skill + Burp MCP. Chi tiết đầy đủ và đoạn cấu hình MCP cho từng harness: [`docs/multi-harness.md`](docs/multi-harness.md).

## Bước 3 — (Tùy chọn) Thiết lập Burp MCP

**Bỏ qua bước này nếu bạn không có Burp Suite Pro.** Gói vẫn hoạt động tốt ở chế độ chỉ-curl (`cbh recon target.com` v.v.). Thiết lập sau khi/bất cứ khi nào bạn dùng Burp.

Trong Burp Suite:
1. Vào **Extensions** → **BApp Store** → tìm "MCP Server" → Install
2. Xác nhận tab **Output** hiển thị: `Started MCP server on 127.0.0.1:9876`
3. Ghi lại đường dẫn nó giải nén JAR proxy tới (thường là `~/.BurpSuite/mcp-proxy/mcp-proxy-all.jar`)

Trong terminal của bạn:

```bash
# macOS / Linux
claude mcp add burp -s user -- java -jar ~/.BurpSuite/mcp-proxy/mcp-proxy-all.jar
```

```powershell
# Windows (PowerShell)
claude mcp add burp -s user -- java -jar "$HOME\.BurpSuite\mcp-proxy\mcp-proxy-all.jar"
```

Kiểm chứng trong một phiên `claude` mới:

```
/mcp
```

Bạn sẽ thấy `burp · ✓ connected`.

## Bước 4 — (Tùy chọn) Làm mới các skill mượn từ upstream

Gói đi kèm một ảnh chụp đóng băng các skill của shuvonsec. Để kéo bản mới nhất từ upstream và đóng gói lại:

```bash
# macOS / Linux
chmod +x scripts/install-community-skills.sh
./scripts/install-community-skills.sh

# Windows (PowerShell)
pwsh ./scripts/install-community-skills.ps1
```

Thao tác này clone `shuvonsec/claude-bug-bounty` vào `~/security-research/community-skills/` và chạy trình cài đặt của nó. Hữu ích khi bạn muốn các mẫu săn mới hơn; không cần cho lần thiết lập đầu tiên.

> **Ghi chú Windows:** upstream `shuvonsec/claude-bug-bounty` đi kèm trình cài đặt bash
> của riêng nó. `install-community-skills.ps1` chạy nó qua `bash` của Git-for-Windows
> nếu có, và bỏ qua (kèm thông báo) nếu không. Cài Git for Windows
> (https://git-scm.com).

## Bước 5 — (Tùy chọn) Thiết lập công cụ tái tạo skill

Nếu bạn muốn tái tạo các skill theo lớp `hunt-*` từ các báo cáo HackerOne đã công bố mới theo định kỳ:

```bash
cd ~/security-research
git clone https://github.com/shuvonsec/public-skills-builder.git
cd public-skills-builder

# Need Python 3.10+ — use Homebrew on macOS
brew install python@3.12
/opt/homebrew/bin/python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt 2>/dev/null || pip install anthropic httpx pydantic requests

# Configure API keys
cp .env.example .env
# Edit .env:
#   ANTHROPIC_API_KEY=sk-ant-...
#   H1_API_KEY=your_h1_username:your_h1_token
```

> **Quan trọng**: API Anthropic và Claude Max là hai hệ thống thanh toán riêng biệt. Max cho bạn quyền truy cập Claude Code; API tính tiền theo token. Bạn cần cả hai khóa (`console.anthropic.com/billing` cho khóa API) để chạy công cụ sinh.

Chạy công cụ sinh:

```bash
python3 public_skills_builder.py --source h1-public --program shopify --limit 200
```

Các chương trình H1 khác có số báo cáo đã công bố cao: `gitlab`, `hackerone`, `mail-ru`, `valve`, `uber`, `twitter`. Công cụ sinh xuất ra các tệp `.md` phẳng trong `skills/` — bạn cần bọc mỗi tệp trong cấu trúc thư mục riêng của nó (`hunt-name/SKILL.md`) trước khi cài vào `~/.claude/skills/`.

### Vấn đề đã biết với public-skills-builder

| Vấn đề | Cách sửa |
|---|---|
| `unsupported operand type: str \| None` | Python <3.10 — cài 3.12 qua Homebrew |
| `Filter parameters must contain at least one program handle` | Thêm `--program <handle>` |
| `Could not fetch ngalongc/bug-bounty-reference` | URL nhánh `master` bị hardcoded — vá script để thử `main` trước |

## Bước 6 — Kiểm thử khói (smoke-test)

Mở một phiên `claude` mới trong bất kỳ thư mục nào:

```bash
claude
```

Thử một bài kiểm tra kích hoạt lớp săn:

```
I have a reflected user input that's rendered into the page HTML — testing for XSS. What payloads should I try?
```

Kỳ vọng: Claude kích hoạt `hunt-xss` và dẫn bạn qua các mẫu phát hiện + payload.

Thử luồng kiểm chứng:

```
/triage
```

Rồi mô tả một phát hiện giả định. Kỳ vọng: Claude chạy Cổng 7 Câu Hỏi.

Thử khung đợt kiểm thử:

```bash
hunt acme-test
ls ~/Targets/acme-test/
```

Kỳ vọng: một thư mục hoàn chỉnh với `CLAUDE.md`, `scope.md`, `findings/`, `evidence/`, `submissions.txt`, `notes.md`, `.gitignore`.

Nếu cả ba bài kiểm thử khói đều qua, bạn đã thiết lập xong.

## Bước 7 — Dọn dẹp

Xóa mục tiêu kiểm thử:

```bash
# macOS / Linux
rm -rf ~/Targets/acme-test

# Windows (PowerShell)
Remove-Item -Recurse -Force "$HOME\Targets\acme-test"
```

Rồi đi tìm một chương trình thật và đưa nó vào việc. Xem [USAGE.vi.md](USAGE.vi.md) để biết hướng dẫn quy trình đầy đủ.

## Khắc phục sự cố

| Triệu chứng | Nguyên nhân khả dĩ | Cách sửa |
|---|---|---|
| `/mcp` không hiển thị burp | Burp Suite không chạy, hoặc tiện ích chưa nạp | Mở lại Burp, xác nhận tab Extensions hiển thị MCP Server với "Loaded" được tick |
| `hunt: command not found` (macOS/Linux) | Shell chưa nhận dòng `source` | Khởi động lại terminal, hoặc `source ~/.zshrc` |
| `hunt` không được nhận diện (Windows) | PowerShell chưa nạp profile | Mở cửa sổ PowerShell mới, hoặc `. $PROFILE`; kiểm tra chính sách thực thi là `RemoteSigned` hoặc ít hạn chế hơn (`Get-ExecutionPolicy -List`) |
| Skill không kích hoạt như kỳ vọng | Từ khóa trong trường mô tả không khớp | Nhắc rõ lớp lỗi trong prompt của bạn (vd: "I'm testing IDOR on this endpoint") |
| `burp - get_proxy_history_regex` trả về rỗng | Lịch sử proxy của Burp trống cho mục tiêu đó | Duyệt mục tiêu qua Burp trước để làm đầy lịch sử |
| Lỗi build Python trong bước 5 | Đang dùng Python hệ thống 3.9 | macOS: dùng Homebrew Python 3.12 (`/opt/homebrew/bin/python3.12 -m venv .venv`); Windows: dùng trình cài đặt chính thức từ python.org hoặc `py -3.12 -m venv .venv` |

## Gỡ cài đặt

Trình cài đặt ghi lại một manifest ghi chính xác những gì nó đã đặt (dưới
`~/.claude/.skill-manifests/claude-bughunter.txt`). Xóa dấu vết đó — và
**chỉ** dấu vết đó — bằng:

```bash
# macOS / Linux
bash scripts/install.sh --uninstall

# Windows (PowerShell)
pwsh ./scripts/install.ps1 -Uninstall
```

Thao tác này xóa các skill, lệnh slash của gói, script `hunt.sh`/`hunt.ps1`, và
dòng source trong shell-rc của nó. Các bản sao ở harness phụ chỉ bị xóa khi trình cài đặt
ghi nhận nó đã cài tới harness đó. Nếu bạn đã cài các bản sao harness phụ
bằng một trình cài đặt cũ hơn, hãy xóa những bản sao đó thủ công. Các skill bạn cũng đã cài từ **gói chị em**
[Claude-OSINT](https://github.com/elementalsouls/Claude-OSINT) — `offensive-osint`
và `osint-methodology` — được **giữ lại** nếu manifest của Claude-OSINT vẫn nhận chúng là của nó,
nên gỡ một gói không bao giờ làm hỏng gói còn lại. (Các bản sao lưu cài đặt dưới
`~/.claude/install-backups/` được để nguyên; xóa thủ công nếu bạn muốn.)

Nếu bạn đã cài qua **plugin** thay vì script: `/plugin uninstall claude-bughunter@elementalsouls`.

Burp MCP, nếu bạn đã kết nối nó, được gỡ riêng: `claude mcp remove burp`.
