# Update 35.6.1 — Reward Audit & Drop Inspection

Bản vá tập trung vào phần thưởng khi chiến thắng, đặc biệt là Marine Ford Raid (Marine Fort Key), và bổ sung giao diện xem tỷ lệ rơi đồ bằng ảnh. Không cần tải lại thư mục `assets/`. Các màn hình trong game sử dụng tiếng Anh.

## 1. Nguyên nhân Marine Ford không rơi thẻ ở Difficulty 1000

Trong phiên bản cũ, công thức tỷ lệ rơi thẻ thực ra đã đúng: xác suất của một lượt rơi Secret tăng tuyến tính từ **1% đến 10%**, rồi chọn Ace / Marco / Mihawk theo trọng số 55 / 35 / 10.

Lỗi nằm ở bước kiểm tra quyền nhận và bước cấp thẻ: dữ liệu `claimedSecrets` ghi nhớ vĩnh viễn rằng tài khoản đã từng nhận một thẻ. Khi một lượt RNG trúng thẻ đã được ghi nhận (hoặc thẻ đang sở hữu), kết quả bị loại. Cả hàm cấp thẻ cũng từ chối cấp lại. Trạng thái này tồn tại kể cả khi người chơi đã dùng, tiến hóa hoặc xử lý bản sao cũ. Vì vậy, tài khoản đã từng nhận cả ba thẻ có thể có tỷ lệ nhận thẻ thực tế **0%**, kể cả ở Difficulty 1000.

Đây là lỗi có thể tái hiện từ mã và dữ liệu lưu cũ; không có bản save của tài khoản gặp lỗi nên không thể khẳng định chính xác lịch sử sở hữu của tài khoản đó.

### Cách sửa

- Marine Ford: các thẻ Ace, Marco, Mihawk có thể rơi nhiều lần, kể cả khi đã sở hữu. Shibuya cũng bỏ giới hạn tương tự đối với Jogo và Haruta. Không thay đổi độ hiếm, trọng số hoặc chỉ số thẻ.
- Giữ lịch sử nhận cũ để không phá dữ liệu; mỗi lượt Raid mới ghi mã lần nhận vào `raidCardReceipts`. Đây chỉ là một mã gần nhất cho mỗi thẻ, không phải danh sách tích lũy vô hạn.
- Cấp số lượng bản sao đúng cho biến thể Mutation đã roll và tổng bộ sưu tập, khởi tạo tiến độ thẻ và lưu cùng biên nhận. Nếu bước lưu sau đó bị lỗi, lượt thưởng chờ được khôi phục mà không cấp hai lần.
- Các lượt thưởng đang chờ từ phiên bản cũ vẫn tuân theo quy tắc cấp cũ để tránh nhân đôi trong lúc nâng cấp.
- Difficulty trong hệ thống Raid/Boss Event hiện hữu vẫn giới hạn 1–1000. Đầu vào cao hơn 1000 được chặn ở tỷ lệ tối đa, không có chỉ số mảng vượt giới hạn.

| Thẻ Marine Ford | Difficulty 1 | Difficulty 1000 |
|---|---:|---:|
| Ace | 0,55% | 5,5% |
| Marco | 0,35% | 3,5% |
| Mihawk | 0,10% | 1% |
| **Tổng xác suất nhận một thẻ** | **1%** | **10%** |

Tổng xác suất là một lượt chọn có trọng số, không phải ba lượt độc lập. Mỗi trận thắng ở Difficulty 1000 vẫn có 90% xác suất không nhận thẻ; không thêm cơ chế bảo hiểm hoặc tăng tỷ lệ ngoài yêu cầu. Với 300 trận thắng, giá trị kỳ vọng là 30 thẻ, nếu các lượt RNG độc lập.

## 2. Kết quả kiểm tra phần thưởng theo từng chế độ

Các tỷ lệ bên dưới là xác suất gốc, tính trên đúng sự kiện ghi trong bảng. Hệ số Drop Multiplier áp dụng vào **số lượng** của các phần thưởng được phép nhân, không tự động tăng tỷ lệ rơi thẻ hoặc vật phẩm đặc biệt.

| Chế độ | Kiểm tra và thay đổi |
|---|---|
| Marine Ford Raid | Sửa giới hạn nhận thẻ vĩnh viễn, đối chiếu ID cả ba thẻ, thử cấp lại và khôi phục dữ liệu lưu sau lỗi. |
| Holy Grail Raid | Excalibur Sword 0,8–8% mỗi trận thắng. Kiểm tra cả ID vật phẩm, recipe Saber → Saber Knight và cấp vật phẩm. |
| Shibuya Raid | Jogo 0,31–3,1%; Haruta 5,2–52%; Cursed Finger 0,1–1%. Ba lượt độc lập. Bỏ giới hạn nhận lại thẻ cũ tương tự Marine Ford. |
| Akatsuki Raid | Pain 0,05–5%; Mangekyo Eye 0,03–3%. Hai lượt độc lập. Kiểm tra phần thưởng Pain, vật phẩm tiến hóa và Raid Key từ Time Trial. Lưu kết quả RNG Key đã chốt để lỗi lưu không tạo lượt roll khác. |
| Alucard Boss Event | Alucard 0,6–6%; Jackal Guns 1–20%, độc lập. Kiểm tra bản Relic được roll và lưu đúng. |
| Lucius Boss Event | Lucius 0,5–5%; kiểm tra ID và bản sao Mutation được cấp. |
| Gomen Boss Event | Gojo Eye 0,8–8%; đối chiếu vật phẩm tiến hóa Gojo Young → Gojo Revice. |
| Ragna Boss Event | Ragna 0,1–1%; kiểm tra cấp thẻ. |
| Pride Boss Event | Meliodas 0,01–1%; Pride Sun 0,01–3%, độc lập; đối chiếu thẻ và recipe tiến hóa Escanor. |
| Rumbling Rift | Eren Rumbling 0,5%; ODM 5%. Khi dùng Guarantee Shard, một trong hai phần thưởng được chọn có trọng số: khoảng 9,090909% và 90,909091%. Sửa biên cuối của phép chọn để luôn nhận đúng một loại nếu dùng bảo đảm. |
| Hueco Rift | Ulquiorra 0,4%; Hakka Earring 0,1%; Guarantee Shard tương ứng 80% và 20%. Kiểm tra cấp cả thẻ và vật phẩm khi roll tự nhiên đều thành công. |
| Normal 4v4 / Duel 1v1 | Kiểm tra VNĐ, EXP, Marine Ford Key 10% khi thắng, Holy Grail Key 50% trên mỗi địch Fate đủ điều kiện, Shibuya Key khi trận hợp lệ kết thúc trong Malevolent. Không cấp Key từ Sandbox/PvP. Potion: tổng tỷ lệ có pity, chia đều cho bốn loại; sửa việc lưu số lượng và pity cùng lúc, không báo nhận thành công khi lưu thất bại. Điểm Drop Chance mới của trận được sử dụng cho lượt thắng kế tiếp, để preview trước trận khớp với lượt roll thực tế. |
| Tower | Kiểm tra Tower Coins theo floor, VNĐ theo tổng sát thương, các thẻ Champion theo mốc floor và Potion/Bread. Sửa rollback coin/floor nếu lưu thất bại. Thẻ Champion vẫn nhận theo mốc một lần như trước. |
| Normal Time Trial | Shards cho mỗi địch gốc bị hạ, minion/boss theo bảng riêng; Namek Portal Tier 1: 20% khi thắng phòng. Sửa rollback Shards khi lưu lỗi. |
| Material Time Trial | Đối chiếu 20 loại nguyên liệu, tỷ lệ riêng theo nguyên tố và ID kho đồ. Ngăn clone/summon sinh trong trận trở thành nguồn nguyên liệu ngoài các địch gốc của phòng. |
| EXP Time Trial | EXP = floor(tổng sát thương × 0,15), theo quy tắc giới hạn cấp. Không cấp Shards/VNĐ hoặc Portal. |
| Cả ba Time Trial | Akatsuki Raid Key 30% khi thắng với ít nhất một Ninja trong đội hình ban đầu. Với Normal/Material, mỗi 5 phòng thắng hợp lệ có 80% cơ hội một Slime Portal Tier 1 hoặc 2 (40% mỗi tier). Hiển thị đúng lượt hiện tại và tên Portal vừa nhận. Không tính phòng được skip như một lần nhận thưởng. |
| Namek / Slime Portal | Kiểm tra bảng thức ăn EXP, 50% nâng tier 1–4 đối với Host, 1% Secret Portal tại Tier 5, thẻ Secret Portal Solo 100% / Party 10% cho mỗi người. Hiển thị tỷ lệ theo lựa chọn Solo/Party, không đổi phần chia Guest/MVP. |
| Infinity | Kiểm tra công thức Star Orb theo wave và thưởng cá nhân tuần dựa trên best wave × 100. Chặn đầu vào wave không hợp lệ/cực lớn trước khi tính khoảng phần thưởng; không đổi tốc độ tăng thưởng. |
| Spooky Hunt | Coin theo kill và wave; Wave 50 mới có Headless Horseman 5%, Myers 1%, Machete 1%, x2 vào Halloween. Bảng preview và lượt roll dùng chung hàm; đối chiếu pool thẻ Capsule. |
| Ball vs Ball | Giữ phần thưởng Arena cùng bonus Gem độc lập 0–5, mỗi số lượng 1/6 khi thắng (xác suất nhận ít nhất một Gem là 5/6). Có preview trong lobby. |
| Auto Chess | Đối chiếu bảng placement VNĐ, Star Orb, Gem, Elo. Giữ nguyên 2× Gems và 3× Elo dương trong multiplayer đủ điều kiện; Gem không nhân theo boost. Thêm ô thưởng trực quan tại Guide → Ranked, bảng từng hạng vẫn giữ nguyên. |
| Sailing Sea | Giữ nguyên phần thưởng Treasure Chest theo hạng Update 35.6: 12–15 / 7–9 / 4–6 / 2–3 / 1 / 0–1. Thêm bảng preview tại Harbor; không thay đổi lưu run local-only, khóa mở chest hoặc cách tính thưởng. |
| Penalty Kick | Đối chiếu ví Football Tokens: 2 mỗi cú sút, thêm 8 khi ghi bàn, thêm 50 nếu hoàn hảo 5/5. Mỗi cú sút có giao dịch lưu riêng; không có bảng drop thẻ ngẫu nhiên. |
| Online PvP / Sandbox | Không có phần thưởng tiến trình tài khoản; không đưa bảng drop PvE vào các trận này. |
| Quest / Achievement / tiến hóa / kho đồ | Đối chiếu ID thẻ thưởng trong danh sách nhiệm vụ và achievement, các cặp nguồn → đích và item của toàn bộ recipe tiến hóa. Không thay đổi điều kiện hoàn thành hoặc mốc nhận một lần. |
| Hextech / Capsule / Treasure Chest | Kiểm tra luồng phần thưởng trong kho: Hextech 99% skin / 1% thẻ, đền skin trùng 150 Gems; Spooky Capsule chọn thẻ theo pool; Treasure Chest hiện chưa có loot table và vẫn khóa. Không thêm lượt mở hoặc đổi phí. |

Bread là phần thưởng thêm 1–3 base ở các trận thắng có ngữ cảnh nhiệm vụ hợp lệ (Arena/Tower, Raid, Boss Event, Rift, Time Trial, Spooky Hunt, Ball). Sửa mô tả cũ gây hiểu nhầm rằng mọi mode đều có Bread; giữ nguyên cơ chế không cấp Bread trong Portal, Infinity, Auto Chess, Sailing Sea, PvP hoặc Sandbox.

### Kiểm thử

- Mô phỏng **300 trận Raid thắng tại Difficulty 1000** trên tài khoản thử nghiệm đã sở hữu cả ba thẻ và có cờ nhận cũ. Kết quả với RNG có seed: **27 thẻ** (Ace 20, Marco 6, Mihawk 1). Số lần thắng, Key đã tiêu và số bản sao trong bộ sưu tập khớp.
- Mô phỏng lỗi lưu ở bước chốt Raid sau khi thẻ đã vào bộ sưu tập: khôi phục thành công, không cấp thêm bản sao lần hai. Tải lại trang giữ đúng số lượng.
- 166 kiểm tra bảng thưởng/ID/điều kiện ở nhiều mode, gồm Difficulty 1, 1000 và đầu vào >1000. Ép lượt RNG thành công trong trình duyệt thử nghiệm để kiểm tra đường cấp thật ở 4 Raid, 5 Boss Event, 2 Rift, Potion, Material, Portal drop từ Time Trial và Akatsuki Key; kiểm tra lỗi lưu Potion và việc loại clone khỏi nguồn Material.
- Kiểm tra UI Ace và Excalibur Sword → Saber Knight trên kích thước 1440 px và 390 px, đóng modal bằng nút hoặc Escape, kiểm tra Ball và Sailing Sea lobby. Kiểm tra cú pháp toàn bộ script sửa đổi. Không có lỗi khởi tạo JavaScript ở các lần thử này.
- Các mode còn lại được kiểm tra công thức, registry, quy tắc và đường lưu trong mã; không phải khẳng định đã chơi đủ mọi tổ hợp trận trực tiếp, hoặc xác minh dịch vụ multiplayer/Firestore thật. Kiểm thử trình duyệt cục bộ dùng ảnh đại diện thay thế nếu asset gốc không có trong môi trường thử.

## 3. Giao diện xem vật phẩm rơi mới

- Tới Battle Arena, chọn mode, Raid type và Difficulty. Mục **Potential Drops** sẽ cập nhật theo đúng bảng hiện tại. Tỷ lệ đặt giữa ảnh, thẻ có khung màu rarity, vật phẩm có ảnh/icon tương ứng. Mục có tỷ lệ 0% vẫn cho xem điều kiện để nhận.
- Bảng phân biệt tỷ lệ mỗi trận thắng, mỗi địch đủ điều kiện, lượt có bảo đảm, điều kiện thời tiết, phần thưởng theo hạng và thưởng tuần. Các con số là tỷ lệ của đúng đối tượng trên ô, không nhầm tỷ lệ tổng của một nhóm với tỷ lệ của từng thẻ.
- Bấm vào bất kỳ ô thưởng nào để mở **Drop Inspection**. Thẻ hiển thị ảnh, rarity, element, category, base HP/ATK và toàn bộ passive. Vật phẩm tiến hóa tự tìm recipe và hiển thị thẻ nguồn → thẻ kết quả, cấp độ và số lượng. Relic dùng giao diện kiểm tra có sẵn; item thường hiển thị công dụng và nguồn nhận.
- Sau trận, **Rewards Received** cho biết phần thưởng đã ghi nhận trong lần chơi; có thể kiểm tra trực tiếp thẻ, vật phẩm, Mutation hoặc Relic. Các thông báo tổng kết cũ vẫn được giữ.
- Các bảng có cuộn riêng, tương thích mobile; nếu ảnh không tải được sẽ hiện biểu tượng thay thế. Không poll hoặc roll RNG khi chỉ mở preview.

## 4. Cài đặt

1. Sao lưu thư mục game và tiến trình Local Save hiện tại.
2. Giải nén ZIP vào thư mục gốc của phiên bản **Update 35.6**; đồng ý ghi đè các bản cũ trùng tên. Thêm `reward_preview.js`.
3. Không xóa `assets/`, không xóa dữ liệu trình duyệt, không đổi Firebase. Tất cả ID cũ và key lưu chính được giữ nguyên.
4. Mở lại game và nhấn **Ctrl + F5** (trên mobile, đóng tab rồi mở lại và làm mới). Bản vá đã cập nhật phiên bản cache của script/CSS được sửa.
5. Kiểm tra Marine Ford Difficulty 1000: ô Ace 5,5%, Marco 3,5%, Mihawk 1%. Thắng một lượt Raid bằng Key như bình thường. Tỷ lệ ngẫu nhiên không đảm bảo mỗi trận có thẻ.

### Danh sách file trong ZIP

- `app.js`, `index.html`, `styles.css`, `reward_preview.js`: xử lý biên nhận Raid, tích hợp bảng preview/inspection, loot sau trận, UI và cache.
- `raid.js`, `boss_event.js`, `rift.js`, `spooky.js`: bảng xác suất, sửa lỗi logic rơi đồ và chia sẻ dữ liệu với preview.
- `inventory.js`, `storage.js`, `exp_food.js`: cấp Potion an toàn và đồng nhất mô tả nguồn thưởng.
- `tower.js`, `timetrial.js`, `materials.js`: xử lý thưởng, rollback lỗi lưu và điều kiện địch gốc.
- `portals.js`, `portal_rules.js`, `portal_combat.js`: chia sẻ tỷ lệ và hiển thị Portal nhận được, phần thưởng khi kết thúc.
- `infinity.js`, `infinity_rules.js`: bảng preview Star Orb và giới hạn đầu vào.
- `ball_arena.js`, `ball_view.js`, `autochess_panels.js`, `sailing_ui.js`: hiển thị thưởng trong các mode liên quan.
- `README.md`: tài liệu này.

Không có file không đổi, asset, nhạc hoặc dữ liệu save thử nghiệm trong gói.
