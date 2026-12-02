# Update 35.6.2 — Nén Cloud Save và tách Leaderboard

**Có sửa `firestore.rules`. Cần cập nhật và bấm Publish trong Firebase Console → Firestore Database → Rules trước khi dùng bản vá.** Nếu dự án đang có rules tùy chỉnh, hãy gộp hai thay đổi ở `/users/{uid}` và `/leaderboards/{uid}` thay vì ghi đè các quy tắc riêng.

### Vì sao save lớn bị chặn?

Update 35.5.2 đặt trần **90.000 byte** ở cả trình duyệt lẫn Firestore Rules. Giới hạn này vẫn áp dụng sau khi nén. Nếu trình duyệt thiếu API nén, phiên bản cũ còn gửi nguyên mã Base64 chưa nén. Hồ sơ có nhiều thẻ và Relic vì thế có thể bị chặn dù Firestore cho phép tài liệu tối đa [1 MiB (1.048.576 byte)](https://firebase.google.com/docs/firestore/quotas#collections_documents_and_fields).

- Bản vá tăng trần payload đã mã hóa lên **850 KB (850.000 byte UTF‑8)** ở cả client và rules, chừa chỗ cho các trường khác trong cùng tài liệu. Không khôi phục cơ chế chia nhỏ save hay xóa tài liệu nền.
- Cloud Save chỉ lưu dữ liệu tiến trình cần thiết. Bỏ thông tin hiển thị có thể lấy lại từ danh mục và các giá trị mặc định; giữ số bản sao/thẻ, cấp/EXP, Mutation, Relic roll và liên kết trang bị, vật phẩm tùy chỉnh, biên nhận và các cờ tiến trình. Sailing Sea vẫn chỉ lưu trên thiết bị.
- Dùng `CompressionStream('gzip')` + Base64. Khi thiếu API trình duyệt, bộ nén/giải nén gzip đồng bộ dùng thuật toán LZ77 của Pako chạy ngay trong game; không tải từ CDN. Hai đường dùng chung định dạng `acgz1:` và giữ nguyên Unicode.
- `Load Cloud Save` và `Restore from Code` đọc được gzip, mã Base64 bảo vệ cũ và JSON gói save cũ (dạng văn bản hoặc Base64). Mã bảo vệ vẫn phải khớp checksum; mọi lần khôi phục vẫn kiểm tra dữ liệu trước khi thay thế tiến trình. Các bản cloud chia mảnh cũ vẫn đọc được.
- Vẫn giữ nhịp tự đồng bộ **1 giờ**, bỏ qua ghi khi hash tiến trình không đổi, và giữ chặn bấm Upload liên tiếp **10 giây**. Nếu payload đã nén vẫn vượt 850 KB, có thể dùng **Copy Backup Code** để giữ bản sao đầy đủ.

### Leaderboard

Khi bấm **Upload Local Save**, Leaderboard được ghi riêng bằng một bản tóm tắt nhỏ: UID, tên, lượt roll, sức mạnh/cấp của thẻ mạnh nhất, mốc Time Trial và số thẻ khác nhau. Tỷ lệ nén, kích thước và kết quả ghi Cloud Save riêng tư không khóa việc cập nhật điểm. Trạng thái sẽ báo riêng phần nào đã lưu. Chỉ tài khoản sở hữu UID được ghi điểm cho UID đó; rules vẫn kiểm tra cấu trúc, giới hạn các trường và hỗ trợ hồ sơ từ client cũ. Tự đồng bộ theo giờ không thêm lượt ghi Leaderboard.

### Cài đặt và kiểm tra

1. Publish `firestore.rules` đã cập nhật như trên. Không cần đổi Firebase config.
2. Giải nén vào thư mục gốc của Update 35.6.1, ghi đè các file trùng tên và giữ đúng đường dẫn `vendor/cloud_gzip.js`. Tải lại bằng **Ctrl + F5**.
3. Đăng nhập, bấm **Upload Local Save**, rồi mở Leaderboard để kiểm tra. Nếu cần, tạo một **Backup Code** riêng trước khi thử chức năng khôi phục.

Kiểm thử: gói đại diện **416.893 byte JSON → 41.822 byte gzip/Base64** (43.994 byte với fallback), khôi phục đúng 680 Relic và liên kết trang bị. Thử trong trình duyệt với Firestore giả lập: tải lên và khôi phục gói **110.230 byte** chứa 3.000 Relic; tài liệu điểm thử nghiệm chỉ 156 byte ở dạng JSON. Kiểm tra thêm đúng mốc 850.000 byte, điểm vẫn cập nhật khi save riêng bị từ chối, mã cũ và nhịp ghi theo giờ. Chưa triển khai lên Firebase sản xuất.
