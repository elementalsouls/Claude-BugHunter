# Máy chủ HackerOne MCP

**Ngôn ngữ khác:** [English](README.md)

Một máy chủ MCP qua stdio cung cấp cho agent dữ liệu HackerOne trong lúc săn lỗi và viết báo cáo. Nó chỉ dùng thư viện
chuẩn của Python và tái sử dụng hình dạng client GraphQL của HackerOne từ
`skills/offensive-osint/scripts/h1_reference.py`.

## Công cụ

| Công cụ | Cần khóa | Trả về những gì |
| --- | :---: | --- |
| `search_disclosed_reports` | Không | Các báo cáo Hacktivity đã công bố cho một truy vấn và/hoặc chương trình: tiêu đề, URL, mức độ nghiêm trọng, CWE, bounty, phiếu bầu. Dùng nó để kiểm tra trùng lặp trước khi báo cáo. |
| `get_program` | Không | Bounty cơ sở của một chương trình công khai, khoảng bounty trung bình, số báo cáo đã xử lý, ngày ra mắt và trạng thái. |
| `get_program_scope` | Không | Phạm vi có cấu trúc của một chương trình công khai (tài sản trong phạm vi và ngoài phạm vi, điều kiện nhận bounty, mức độ nghiêm trọng tối đa, hướng dẫn) và văn bản chính sách. |
| `get_report` | Không | Thân bài viết của một báo cáo đã công bố cộng một danh sách trắng metadata công khai, theo `id` dạng số hoặc `url` của báo cáo (không cần khóa). |
| `list_my_programs` | Có | Các chương trình tài khoản của bạn nhìn thấy được, gồm cả lời mời riêng tư. |
| `get_my_program` | Có | Chính sách và phạm vi đầy đủ của một chương trình như tài khoản của bạn nhìn thấy. |
| `list_my_reports` | Có | Các báo cáo của chính bạn và trạng thái của chúng, tùy chọn cho một chương trình. |

Các công cụ đăng nhập chỉ xuất hiện khi `HACKERONE_API_USERNAME` và `HACKERONE_API_TOKEN` được đặt. Chúng dùng
Hacker API chỉ-đọc; không thứ gì trong máy chủ này nộp hay thay đổi bất cứ điều gì trên HackerOne. Tạo token trong
HackerOne **Settings → API Token**.

## Kết nối nó

Khi cài dưới dạng plugin Claude Code, máy chủ đi kèm sẵn: nó chỉ khởi động khi plugin được bật, chạy
từ bản sao đã cài của plugin, và nhận tên người dùng cùng token tùy chọn dưới dạng tùy chọn plugin (token được giữ
trong kho lưu trữ an toàn):

```bash
echo '{"hackerone_api_username":"<your username>","hackerone_api_token":"<your token>"}' | claude plugin configure claude-bughunter@elementalsouls --values-stdin
```

Không có plugin, đăng ký thủ công. Claude Code:

```bash
claude mcp add --scope user hackerone -- python3 /path/to/Claude-BugHunter/mcp/hackerone/server.py
```

Với các công cụ đăng nhập:

```bash
claude mcp add --scope user hackerone \
  -e HACKERONE_API_USERNAME=<your username> -e HACKERONE_API_TOKEN=<your token> \
  -- python3 /path/to/Claude-BugHunter/mcp/hackerone/server.py
```

Trên Windows hãy đưa đường dẫn đầy đủ tới `python.exe`: `python3` ở đó thường là stub của Microsoft Store, vốn không
chạy Python.

Các client khác dùng cùng lệnh và đối số dưới dạng một mục máy chủ stdio.

## Cú pháp tìm kiếm

`query` đi tới công cụ tìm kiếm của chính HackerOne, nên `AND` / `OR` hoạt động (`oauth AND redirect_uri`). `program` thêm
`team_handle:<handle>`, thứ HackerOne lọc phía máy chủ. `sort` là `relevance` (mặc định), `votes` hoặc `bounty`.
Kết quả bị giới hạn ở 50 mỗi lần gọi.
