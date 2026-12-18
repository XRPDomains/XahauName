# Đấu giá tên ngắn .xah

Đặc tả đề xuất cho bản Testnet. Tên gốc từ 1 đến 4 ký tự chưa có chủ có thể mở phiên bằng giá đặt đầu tiên. Tên từ 5 ký tự trở lên tiếp tục đăng ký theo bảng giá hiện hành. Subname và tên đã có chủ giữ nguyên quy tắc.

## Cấu hình quản trị

| Tham số | Đề xuất ban đầu |
| --- | --- |
| Nhóm độ dài | Mặc định tắt hết. Chọn riêng nhóm 1, 2, 3 hoặc 4 ký tự. Có thể mở nhóm 4 trước, mở thêm nhóm 3 sau, hoặc đóng từng nhóm. Đóng nhóm ngừng mở phiên mới, đồng thời giữ quyền đặt giá đến hạn và quyền quyết toán của phiên đang chạy. |
| Thời gian mở phiên trên toàn hệ thống | 14 ngày. Admin đặt thời điểm bắt đầu và kết thúc theo thời gian đóng ledger. Phiên mở hợp lệ được chạy hết thời hạn riêng. |
| Thời lượng mỗi phiên | 48 giờ tính từ giá đặt đầu tiên được xác nhận. |
| Giá mở theo độ dài | Bốn mức riêng. Dùng giá đăng ký hiện hành của từng độ dài làm giá khởi điểm trên Testnet. |
| Bước giá | Số lớn hơn giữa mức tăng cố định do admin đặt và 5% giá đang dẫn đầu, làm tròn lên đến drop. Ví dụ mức cố định 1 XAH thì giá đang dẫn 20 XAH cần ít nhất 21 XAH, giá đang dẫn 100 XAH cần ít nhất 105 XAH. |
| Gia hạn cuối phiên | Nếu có giá hợp lệ trong 5 phút cuối, kéo hạn đến 5 phút sau giá đó. Tổng thời gian cộng thêm giới hạn 30 phút mỗi phiên. |

Cấu hình lưu on-chain theo phiên bản, dùng số nguyên cho drops, giây và basis points. Snapshot giá mở, bước giá, thời hạn và quy tắc gia hạn khi nhận giá đầu tiên. Giao dịch quản trị thay đổi giá trị cho phiên mở sau đó. DApp hiển thị cấu hình hiện hành và quy tắc đã chốt của phiên đang xem.

Hook quản trị nhận `Invoke` với `xn_auction=01` và `auction_config` dài đúng 68 byte, chỉ chấp nhận tài khoản registry gửi. Dữ liệu lưu trong namespace registry dưới khóa SHA-512Half của `_auction_config_v1`. Layout theo thứ tự là version và lựa chọn nhóm độ dài mỗi trường 1 byte, mở và đóng cửa sổ mỗi trường 8 byte, bốn giá mở mỗi giá 8 byte, bước giá cố định 8 byte, basis points 2 byte, thời lượng phiên 4 byte, khoảng gia hạn và tổng thời gian cộng thêm mỗi trường 2 byte. Các số nguyên dùng big-endian. Mốc thời gian dùng cùng epoch với `ledger_last_time`.

Ở version 2, byte chọn nhóm dùng bit 0 cho tên 1 ký tự đến bit 3 cho tên 4 ký tự. `08` mở riêng 4 ký tự, `0C` mở cả 3 và 4, `00` tắt hết. Version 1 vẫn đọc được, với `01` mở cả bốn nhóm.

## Đặt giá, cấp tên và hoàn tiền

1. Người đặt giá gửi XAH bằng Payment đến tài khoản registry, kèm tên và mã phiên dự kiến. Hook chấp nhận giá đầu tiên nếu tên chưa có chủ và đang trong thời gian mở. Giá tiếp theo phải đủ bước giá theo snapshot. Hai giao dịch cùng ledger được xử lý theo thứ tự áp dụng trên ledger. Chỉ chấp nhận khoản thanh toán XAH trực tiếp, đầy đủ.
2. Giá dẫn đầu được khóa theo phiên. Khi bị vượt, số tiền của giá cũ chuyển sang số dư có thể rút của đúng ví đã trả. Sổ tiền đấu giá theo dõi riêng khoản giữ của từng phiên, tổng nghĩa vụ hoàn trả và khoản doanh thu đã đủ điều kiện chuyển. Tiền đặt giá đang giữ không đi vào luồng Treasury hoặc Referral.
3. Khi hết hạn, bất kỳ ai cũng có thể yêu cầu chốt, kể cả ví tự động hóa. Hook lấy tên, mã phiên, ví thắng và số tiền từ state do chính luồng đặt giá ghi. Ví gọi chốt không thể cung cấp người nhận thay thế. Tạo NFT theo cùng quy tắc tên và token ID của registry, rồi tạo offer dành riêng cho ví thắng.
4. Chỉ ghi doanh thu có thể chuyển sau khi claim đã xác nhận. Nếu mint hoặc tạo offer lỗi, giữ nguyên nghĩa vụ với người thắng. Khi xử lý lại, tra trạng thái NFT và offer đã tồn tại. Nếu hoàn tiền thay cho cấp tên, phải xác nhận quyền claim đã bị hủy trước khi tạo khoản hoàn.
5. Ví đã bị vượt giá có thể rút khoản hoàn về chính ví đã đặt. Một yêu cầu thành công chỉ được tất toán một lần. Khoản đang phát giao dịch hoàn cần trạng thái riêng cho tới khi có kết quả xác thực. Có thể bổ sung tác vụ tự gọi hoàn sau khi mô hình này chạy ổn định trên Testnet.

## Tích hợp vào registry

- Dùng slot được giải phóng sau khi gộp `set-text` và `clear-text` cho Auction Hook trên cùng tài khoản registry. Cập nhật ABI, manifest, SDK, indexer và dApp theo cùng bản triển khai.
- Auction Hook chịu trách nhiệm cấu hình, giá đặt, khóa tên, quyết toán và hoàn. Issuance kiểm tra khóa phiên ở cả đường đăng ký công khai lẫn mint quản trị. Đường cấp tên cho người thắng phải dựa trên state đã xác thực của phiên. Đo ngân sách WASM trước khi chọn vị trí thực thi đường cấp tên, vì nguyên mẫu thêm chặn vào Issuance đã dùng 64.805/65.535 lệnh.
- Khi tắt, chỉ tên ngắn chưa có phiên giữ chỗ mới quay về đăng ký thường. Các phiên đang đặt giá, chờ claim hoặc có nghĩa vụ hoàn vẫn giữ được dữ liệu và quyền xử lý.
- DApp cần xem giá tối thiểu kế tiếp, thời điểm kết thúc theo ledger, lịch sử giá đặt, trạng thái chốt, nút claim và số tiền có thể rút. Bộ test và yêu cầu bằng chứng nằm trong [checklist Testnet](../hook/test/auction-testnet.md).
