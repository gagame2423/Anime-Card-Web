# Update 37 — Bản vá Winter Wonderland

## Sửa save cục bộ và lỗi kẹt khi mở rương

Bản cũ ghi JSON chưa nén. Số lượng thẻ và Mutation đã có trong bảng đếm nhưng còn được ghi lại trong các dòng Inventory kèm dữ liệu hiển thị. Khi tạo bản sao để hoàn tác giao dịch, game có thể ghi thêm một bản lớn ngay lúc bộ nhớ gần đầy. Treasure Chest còn trừ rương và ghi phần thưởng vật phẩm trước khi lưu phần thưởng thẻ. Nếu bước sau gặp `QuotaExceededError`, biên nhận đã trả phí vẫn còn, nên tải lại trang vẫn hiện “Retry to complete delivery”.

Bản vá tự đọc và chuyển save cũ. Save mới lưu chung tài khoản và Inventory trong một bản ghi, tái tạo các dòng thẻ/vật phẩm từ bảng đếm và danh mục khi cần. Bản ghi lớn dùng gzip của game; thông tin thật như cấp, EXP, Mutation, Relic, Artifact, Stat Potential và trang bị vẫn được giữ. Không lưu lại log và bản sao dữ liệu tĩnh của save cũ; Sea Log chỉ lưu 60 dòng gần nhất. Khi gặp giới hạn bộ nhớ, game dọn cache có thể tạo lại, nén các bản ghi cũ còn dùng và thử ghi lại. Không xoá dữ liệu của chế độ khác hay dữ liệu không thuộc game.

- **Treasure Chest, Winter Capsule và Instant Pack:** Trừ vật phẩm, cộng toàn bộ phần thưởng và ghi mã xác nhận trong cùng một lần lưu. Các biên nhận cũ hợp lệ được xử lý tự động khi vào game, dùng đúng kết quả đã quay và không trừ vật phẩm lần nữa. Nếu thẻ đã được cộng từ trước, game chỉ hoàn tất biên nhận.
- Nếu thiết bị từ chối ghi, game có thể giữ giao dịch trong tab qua lần tải lại và tự chuyển về bộ nhớ thiết bị khi ghi được; hãy giữ tab mở đến lúc đó. Nếu cả hai nơi đều không ghi được, game vẫn giao ngay phần thưởng **đã trả phí từ trước** trong phiên và giữ biên nhận gốc để khôi phục. Lượt mở mới không thể lưu sẽ không bị trừ vật phẩm.
- Kiểm thử bằng dữ liệu mô phỏng: hồ sơ có **13.454 biến thể và 455 Relic** giảm từ khoảng **3,55 MB xuống 121 KB**. Đã thử cả bộ nhớ gần đầy thật trong Chromium, trường hợp từ chối lần ghi và tải lại sau khi nhận thưởng. Kích thước thực tế phụ thuộc dữ liệu người chơi. Không cần đổi `firestore.rules`; Cloud Save và mã Backup cũ vẫn đọc được.

## Winter Arcade

- **Hướng dẫn trước khi chơi:** Cả năm trò đều có màn **How to Play & Win** với từng bước, mục tiêu hoàn thành và điều khiển bàn phím/cảm ứng. Có thể đọc hết trước khi bấm **Start Run**.
- **Silent Night Delivery:** Năm sơ đồ nhà khác nhau; mỗi nhà có **3–5 cây thông**. NPC đi qua cửa sang nhiều phòng, dừng quan sát và đổi đường khi cửa bị khóa. Né hình nón đỏ, núp trong bóng tối và dùng **Space / Action** cạnh cây để đặt quà. Đặt xong, theo mũi tên **EXIT** trở lại ống khói rồi bấm **Space / Action** lần nữa để thoát. Mỗi quà nhận **5 Candy Canes**; thoát thêm **22**, cộng thêm 25% tổng thưởng của căn nhà nếu Agent có perk Hero/Supporter.
- **Avalanche Surfer:** Đường tuyết dịu mắt, chướng ngại và Candy Cane dễ phân biệt. Cảnh chuyển dần qua **Sunny Alpine Pine Slope** (0 m), **Twilight Frosted Woods** (1.500 m), **Starlit Aurora Glacier** (3.000 m) và **Candy Cane Village Peak** (5.000 m). Cách điều khiển, tính điểm và phần thưởng giữ nguyên.
- **North Pole Rush:** Mũi tên dẫn đến đúng đồ chơi, bàn giấy đúng màu, trạm ruy băng hoặc xe trượt. Nếu Grinch làm kẹt băng chuyền, mũi tên chỉ vào Grinch trước. Agent Mastermind được chỉ thẳng sang bước ruy băng nếu đã có giấy đúng màu. Chế độ **AUTO** bật chỉ dẫn cả lượt đầu và ba đơn đầu ở những lượt sau; nút **Show Guide Arrows** cho phép bật hoặc tắt theo ý muốn.

## Cài đặt

1. Giải nén bản vá vào thư mục gốc của game **đã cài Update 37**, cùng cấp với `index.html`. Giữ nguyên đường dẫn và chọn ghi đè các tệp trùng tên. Không cần chép lại `assets/`.
2. Tải lại bằng **Ctrl + F5**. Trên điện thoại, đóng và mở lại tab nếu trình duyệt vẫn hiện giao diện cũ. **Không xóa dữ liệu trang web**: bản vá dùng save và biên nhận cũ để tự khôi phục tiến độ.
3. Mở **Storage** để kiểm tra phần thưởng đang kẹt trước đó. Vào **Winter Wonderland** và chọn **Start Featured Game** để xem hướng dẫn mới. Có thể dùng `window.setChristmasMinigame(0)` đến `window.setChristmasMinigame(4)` để thử lần lượt năm trò; dùng `window.setChristmasMinigame('auto')` để trở về lịch xoay theo giờ.
