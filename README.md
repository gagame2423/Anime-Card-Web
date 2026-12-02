# Update 36 — God Valley

**Hotfix ảnh Instant Pack:** Sau khi cài Update 36, giải nén ZIP hotfix vào thư mục chứa `index.html`, chép đè các tệp rồi nhấn **Ctrl + F5**. Cả ba gói dùng chung `assets/items/instantpack.png` trong kho, hoạt ảnh mở gói và phần thưởng rương. Nếu đã giải nén bản đầu, bạn có thể xóa ảnh Instant Pack bị đặt nhầm trong thư mục `assets/item/`. Không cần chỉnh bản lưu.

## Cài đặt

1. Sao lưu thư mục game và chọn **Copy Backup Code** trong **Cloud Account** nếu muốn giữ thêm một bản lưu tiến độ.
2. Giải nén bản vá vào thư mục đang chạy **Update 35.7** (thư mục chứa `index.html`). Giữ đúng đường dẫn con khi chép đè. Khởi động lại trình phục vụ nếu đang chạy bản phát triển.
3. Tải lại trang bằng **Ctrl + F5**. Với Auto Chess Online, Portal Co-op hoặc PvP, cả hai máy cần dùng Update 36 trước khi tạo phòng mới.
4. Không cần sửa `firestore.rules`, xóa dữ liệu trình duyệt hay tạo tài khoản mới. Bản lưu cũ vẫn đọc được. Artifact, số lượng vật phẩm mới và các lượt mở đã ghi nhận đi cùng bản lưu cục bộ, lưu đám mây nén và mã sao lưu.

## Kho đồ và trang bị

- **Stat Cube** và **Perfect Stat Cube** dùng ô vật phẩm tối tiêu chuẩn trong Storage. Ảnh PNG trong suốt giữ nguyên, không còn lớp khung tím ở lưới và khung xem trước.
- **Artifacts** có tab riêng trong Storage. Trong **Card Details → Equip**, hai tab **Relic** và **Artifact** dùng chung lưới biểu tượng: món phù hợp sáng lên, món không phù hợp mờ đi. Bấm một lần để xem món; bấm đúp hoặc bấm **Equip** trong khung xem để trang bị. **Remove** tháo món đang gắn. Artifact có ô riêng với Relic; cả hai dùng chung theo loài thẻ gốc trên mọi bản sao và Mutation. Trong trận, mở khung kiểm tra trang bị để đọc chỉ số đã roll của Artifact.
- **Genkotsu Meteor** chỉ dành cho **Prime Garp**. Mỗi lần rơi, món đồ roll cố định ba số: 50–100% ATK, 30–50% tỉ lệ chí mạng và chu kỳ 7–12 đòn. Giao diện hiển thị số đã roll. Điểm chất lượng lấy trung bình ba chỉ số đã quy về cùng thang điểm, trong đó chu kỳ ngắn tốt hơn. Trên thang 1–30, grade chuyển từ **D** sang **C**, **B**, **A** tại 12,6; 21,3; 27,1. Grade A cần nhiều chỉ số tốt cùng lúc. Artifact không có rarity và không rơi trong Auto Chess.
- Khi vào trận, Prime Garp nhận đúng ATK và tỉ lệ chí mạng ghi trên Artifact trong **5 lượt**. **Galaxy Impact** lặp theo chu kỳ đã roll, vô hiệu nội tại địch **5 lượt**; Stun gốc vẫn **3 lượt**. Đánh mục tiêu mang hệ **Pirate** được thêm **50% sát thương**. Đòn theo sau không đẩy nhanh bộ đếm chu kỳ. Auto Chess, Sailing Sea và PvP chuẩn hóa tiếp tục cân bằng trang bị riêng của chế độ; Artifact tài khoản dùng ở các trận dùng đội hình sở hữu, bao gồm Standard Battle, Portal và Ball vs Ball.

## Instant Pack và Treasure Chest

**Instant Pack x5 / x10 / x25** là ba vật phẩm xếp chồng trong Storage. Bấm **Use** để thực hiện số lượt ghi trên gói: dùng chung pool, thời tiết, Luck, quy tắc Index và thuật toán Mutation của nút Roll, kể cả trường hợp lượt thường không ra thẻ. Tiền thưởng lượt roll, nhiệm vụ, EXP và thẻ trùng được xử lý như lượt Roll tương ứng. Không thêm nút Multi-Roll vào Summon.

Gói phát sáng theo rarity cao nhất đã rút; bấm hoặc vuốt đường mép để xé gói, chờ tự mở hoặc bấm **Skip**. Kết quả xếp từ rarity cao xuống thấp, sau đó theo độ hiếm ghi trên thẻ. Cùng thẻ và cùng Mutation được gộp với số lượng ở góc ảnh. Bấm vào một thẻ để xem chi tiết. Kết quả đã được lưu trước khi diễn hiệu ứng; dừng hoạt ảnh hay tải lại không roll lại.

**Treasure Chest** kiếm được trong Sailing Sea nay mở được từ Storage. Một rương cấp **5 phần thưởng độc lập**, có thể trùng. Tỉ lệ sau đây là xác suất **mỗi ô**, bằng trọng số của dòng chia cho **186,23**, rồi nhân 100. Mỗi ô luôn cấp một phần thưởng. Thẻ từ rương dùng hệ thống Mutation bình thường, nhưng không tính vào số lượt Summon. Có thể mở **Loot odds per slot** trong giao diện rương để xem tỉ lệ và bấm phần thưởng đã nhận để kiểm tra chi tiết.

| Phần thưởng | Trọng số | Xấp xỉ mỗi ô |
|---|---:|---:|
| Figarland Garling | 0,01 | 0,00537% |
| GolD Roger | 0,015 | 0,00805% |
| Charlotte Linlin | 0,025 | 0,01342% |
| Rock Xebec | 0,03 | 0,01611% |
| Bisento | 0,05 | 0,02685% |
| Genkotsu Meteor | 0,1 | 0,05370% |
| Shiki | 1 | 0,53697% |
| Instant Pack x25 | 5 | 2,68485% |
| Instant Pack x10 | 25 | 13,42426% |
| Instant Pack x5 | 50 | 26,84852% |
| Stat Cube ×3–10 | 60 | 32,21822% |
| Perfect Stat Cube ×2–5 | 45 | 24,16367% |

## Bảy thẻ Secret và Bisento

Năm thẻ có trong bảng rương không xuất hiện trong lượt Summon thường. **The Lich** chỉ có trong lượt Roll khi thời tiết **Reaper** đang hoạt động. **Prime WhiteBeard** chỉ tiến hóa từ **Whitebeard Lv. 100 + 1 Bisento**. Dùng **Evolve** trong Card Details; kết quả Lv. 1 giữ Mutation. Trong giao diện xem vật phẩm rơi, Bisento hiển thị công thức tiến hóa.

| Thẻ | Nội tại và cách xử lý tình huống đặc biệt |
|---|---|
| **The Lich** | **Doom Aura** miễn nhiễm điều khiển tâm trí, có thể gây Poison và tạo bản sao khi hạ địch Unhuman. Bản sao dùng nội tại gốc và 66% chỉ số gốc khi vào trận; hỗ trợ tối đa ba bản sao Doom Echo cùng lúc. **Inevitability** kiểm tra vị trí cuối của đội còn sống. Đồng đội được hồi sinh với 66% chỉ số khởi đầu, hồi đầy lượng HP mới và chỉ nhận Doom Aura cơ bản; không thể được hồi sinh hoặc sao chép lần nữa. |
| **Rock Xebec** | **Rock Pirate** cộng dồn hiệu ứng bảo vệ lên Xebec theo số đồng đội Pirate còn sống; mỗi đồng đội Pirate nhận một phần cộng của mình. Đòn thứ ba chọn tối đa hai mục tiêu và xuyên khiên; sát thương cộng thêm vào HP vẫn đi qua giảm sát thương. Đòn thứ mười làm choáng toàn đội địch một lần mỗi trận. |
| **GolD Roger** | **Pirate King** cộng sát thương theo chuỗi đòn trúng cùng một mục tiêu; đổi mục tiêu bắt đầu chuỗi mới. Cửa sổ né kết thúc khi thực hiện đòn thứ 10; miễn Stun có hiệu lực sau đòn đó. Phá khiên tạo một đòn theo sau 70% ATK, không lặp lại chính nó. |
| **Prime WhiteBeard** | **World Shattered** bổ sung vụ nổ vào mỗi đòn thứ ba; vụ nổ phá khiên và đánh HP. Mỗi đòn thứ năm thay đòn chính bằng cú đánh 120% ATK và xóa buff của mục tiêu. Nếu hai mốc trùng nhau thì cả hai kích hoạt. Aura từ một thẻ còn sống vẫn áp dụng theo nguồn của nó. |
| **Charlotte Linlin** | **Soul Fruit** dùng một FSoul để sống sót rồi hồi máu; Bleed vẫn chặn phần hồi máu. Mỗi lần sống sót đổi Homie. Mushroom dựa trên sát thương HP thực nhận, không tự lặp từ sát thương theo lượt hoặc phản đòn. Ghost dùng nội tại gốc đủ điều kiện sao chép của kẻ địch gần nhất do Linlin hạ; Homie mới bỏ bản sao cũ. |
| **Shiki** | **Float Fruit** chuyển địch mạnh nhất (theo HP khởi đầu + 2 × ATK) ra sau và chặn việc đối thủ cưỡng ép đổi vị trí phe Shiki. Di chuyển chủ động vẫn được phép. Trong Ball vs Ball, đổi vị trí các quả cầu tương ứng tại thời điểm hiệu ứng vào trận kích hoạt. |
| **Figarland Garling** | **Celestial Dragon** cộng ATK riêng từng đòn (tối đa +100% trước các nguồn cộng khác). Aura ATK/máu tối đa chỉ buff đồng đội khác; miễn trạng thái 5 lượt khi đồng đội ngã xuống bảo vệ cả Garling. Miễn trạng thái chặn hiệu ứng xấu mới, không xóa hiệu ứng đã có. Đòn đánh bào 25% lượng khiên hiện có thay vì lấy phần trăm máu. |

Các nội tại mới chạy trong bộ máy dùng chung cho Standard Battle, Infinity, Auto Chess, Ball vs Ball và Sailing Sea. Khi chế độ dùng chỉ số tài khoản, **Passive Power** điều chỉnh tỉ lệ và cường độ phù hợp; số lượt, mốc đòn, chi phí và giới hạn cứng không đổi. **Card Index → nút +** cạnh nội tại ghi giá trị đã tăng/giảm trong ngoặc bên cạnh số gốc, tô theo màu grade Passive Power. Battle Log và khung chỉ số trong trận theo dõi các mốc, buff, trạng thái và biến đổi của bộ thẻ mới. **Update Logs** có mục **Update 36: God Valley**.

## Tệp và ảnh

- Thêm `artifacts.js`, `god_valley_passives.js`, `god_valley_rewards.js`, `instant_pack.js`, `passive_scaling.js`, `god_valley.css` và ảnh đính kèm `assets/items/instantpack.png`.
- Ảnh cần chép thêm khi có: `assets/artifact/genkotsumeteor.png`, `assets/items/bisento.png` và các ảnh trong `assets/cards/`: `thelich.png`, `rockxebec.png`, `goldroger.png`, `primewhitebeard.png`, `charlottelinlin.png`, `shiki.png`, `figarlandgarling.png`. Nếu chưa có, giao diện món đồ và phần thưởng dùng hình thay thế. Treasure Chest dùng lại ảnh và âm thanh của phiên bản trước; không cần thêm MP3.
- Tích hợp kho đồ, lưu và đồ họa: `app.js`, `index.html`, `inventory.js`, `storage.js`, `cloud_save_codec.js`, `card_details.js`, `relic_ui.js`, `reward_preview.js`, `chest_opening.js`, `stat_potential.css`, `game_audio_hooks.js`, `update_logs.js`.
- Dữ liệu và chế độ: `cards.js`, `category.js`, `evolution.js`, `passives.js`, `companions.js`, `akatsuki_passives.js`, `yuno.js`, `autochess_combat.js`, `autochess_online.js`, `autochess_view.js`, `ball_combat.js`, `ball_view.js`, `portal_rules.js`, `portals.js`, `portals_party.js`, `pvp_combat.js`, `recommend_team.js`.

## Kiểm tra nhanh bằng console

Mở **F12 → Console** khi không ở trong trận. Nên dùng tài khoản thử vì các lệnh cấp đồ ghi vào tiến độ hiện tại.

```js
window.giveTreasureChests(5);
window.giveInstantPacks(5, 3);
window.giveInstantPacks(10, 3);
window.giveInstantPacks(25, 3);
window.giveGenkotsuMeteor();
window.InventorySystem.grant('bisento', 1);
window.giveStatCubes(100, 100);
window.previewTreasureChestAnimation(); // Chỉ xem hoạt ảnh, không dùng rương, không cấp quà.
```
