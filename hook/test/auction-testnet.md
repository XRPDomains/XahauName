# Nghiệm thu đấu giá trên Xahau Testnet

Phạm vi gồm tên gốc `.xah` từ 1 đến 4 ký tự khi luật đấu giá được bật. Đo độ dài trên nhãn đã chuẩn hóa theo quy tắc hiện hành của Issuance Hook. Tất cả các ca dưới đây đang chờ chạy trên bản triển khai có đấu giá.

Cấu hình cho lượt chạy nhanh trên Testnet dùng cửa sổ mở 15 phút, mỗi phiên kéo dài 2 phút, gia hạn trong 15 giây cuối và cộng tối đa 30 giây. Truyền số giây vào cấu hình on-chain và dùng thời gian đóng ledger làm mốc. Chạy hai phiên song song để kiểm tra cả phiên kết thúc đúng hạn và phiên được gia hạn. Các giá trị thử này chỉ dùng cho tài khoản Testnet riêng.

## Quản lý bật và tắt

Đề xuất dùng cấu hình on-chain do tài khoản quản trị cập nhật. Mặc định tắt khi cài bản nâng cấp. Công cụ admin cần đọc được trạng thái hiện tại và trả về hash giao dịch khi cập nhật. Tắt luật chuyển quyền đăng ký thường trở lại cho tên ngắn chưa bị giữ bởi phiên có nghĩa vụ chưa quyết toán. Quyền mint, claim và hoàn tiền của các phiên đã phát sinh nghĩa vụ vẫn phải tra theo trạng thái của từng phiên.

| Mã | Thao tác | Kết quả cần xác nhận |
| --- | --- | --- |
| A01 | Cài bản nâng cấp trên tài khoản chưa thiết lập cấu hình đấu giá, rồi đọc trạng thái. | Trạng thái mặc định là tắt. Quy tắc đăng ký hiện tại tiếp tục áp dụng. |
| A02 | Admin bật, đọc lại trạng thái đã xác nhận, sau đó tắt và bật lần nữa. | Mỗi thay đổi chỉ có hiệu lực sau khi được xác nhận. Có hash giao dịch và trạng thái đọc lại khớp, không cần cài lại WASM. |
| A03 | Ví thường thử bật hoặc tắt. Admin gửi giá trị ngoài phạm vi cấu hình hợp lệ. | Hook từ chối. Trạng thái hiện tại giữ nguyên. |
| A04 | Tắt khi có phiên đang giữ tiền, phiên đã chốt đang chờ claim và khoản hoàn chưa tất toán. | Tên còn nghĩa vụ vẫn được giữ chỗ. Claim và hoàn tiền đã phát sinh tiếp tục xử lý đúng phiên. Tên ngắn chưa có nghĩa vụ được đăng ký theo luồng thường. |
| A05 | Đổi giá mở, thời lượng, bước giá và cấu hình gia hạn giữa chừng. | Phiên hiện tại giữ snapshot. Phiên tiếp theo nhận cấu hình mới. |
| A06 | Thử mở phiên trước và sau cửa sổ mở. Mở một phiên sát cuối cửa sổ rồi đợi hết cửa sổ. | Không mở ngoài cửa sổ. Phiên đã mở hợp lệ chạy hết thời hạn đã chốt. |
| A07 | Chỉ mở độ dài 4, sau đó mở thêm độ dài 3. Thử độ dài 2, 3, 4 và 5 ở các mốc tương ứng. Gửi cấu hình có bit ngoài bốn nhóm. | Chặn đăng ký trực tiếp đúng nhóm được chọn. Cấu hình chứa bit ngoài phạm vi bị từ chối. |

## Issuance và quyền mint

| Mã | Thao tác | Kết quả cần xác nhận |
| --- | --- | --- |
| I01 | Bật luật. Đăng ký trực tiếp tên chưa có chủ với nhãn dài lần lượt 1, 2, 3 và 4 ký tự. Lặp lại qua đường mint quản trị. | Mỗi giao dịch bị từ chối với lý do đấu giá. Không thu tiền đăng ký ngoài phí giao dịch mạng nếu có, không tạo pending, NFT hay offer. |
| I02 | Khi luật đang bật, đăng ký tên đúng 5 ký tự và tên dài hơn. | Luồng thanh toán, mint, tạo offer và claim thành công với bảng giá đang áp dụng. |
| I03 | Tắt luật rồi đăng ký tên ngắn chưa có chủ. | Luồng đăng ký thường hoạt động trở lại. Tên đã có chủ giữ nguyên chủ sở hữu và token ID. |
| I04 | Bật luật rồi tạo `hi.hello.xah` khi ví sở hữu `hello.xah`. Chuyển Subname cho ví khác rồi thử sửa record bằng cả hai ví. | Luật đấu giá chỉ áp dụng cho tên gốc. Sau chuyển, quyền sửa record thuộc chủ mới của Subname. |
| I05 | Chốt phiên có người thắng và khoản thanh toán được xác nhận trên ledger. Mint, tạo offer và claim. | Kết quả on-chain khớp tên, mã phiên, ví thắng và số tiền phải trả. Chỉ ví thắng nhận được offer và claim thành công. |
| I06 | Thử mint khi phiên chưa chốt, thiếu kết quả, thanh toán chưa xác nhận, sai ví, sai tên, sai phiên hoặc thiếu tiền. Chạy riêng từng biến thể. | Mỗi yêu cầu bị từ chối. Không tạo NFT, offer hoặc đánh dấu đã mint. |
| I07 | Gửi lại yêu cầu hợp lệ sau thành công. Thử hai yêu cầu cho cùng phiên sát nhau. Thử dùng lại khoản thanh toán cho một phiên khác. | Chỉ một lần cấp tên thành công. Chỉ có một NFT và không phát sinh offer hoặc payout trùng. |
| I08 | Thử mở quyền mint cho tên ngắn đã có chủ và thử cấp tên ngắn đang có phiên mở qua đường đăng ký thường. | Chủ sở hữu, token và dữ liệu cũ giữ nguyên. Phiên mở tiếp tục chặn đăng ký trực tiếp khi luật đang bật. |

## Tiền đấu giá và xử lý lỗi

| Mã | Thao tác | Kết quả cần xác nhận |
| --- | --- | --- |
| F01 | Kết thúc phiên có nhiều người tham gia. Kiểm tra hoàn tiền cho những người thua theo cơ chế đã triển khai. | Nợ hoàn trả và khoản thanh toán khớp đúng ví, đúng phiên và đúng số tiền. Quyết toán một phiên không ảnh hưởng số dư đã dành cho phiên khác. |
| F02 | Gửi lại yêu cầu hoàn tiền hoặc thử hoàn vào ví khác. | Mỗi khoản đủ điều kiện chỉ được hoàn một lần về đúng ví. |
| F03 | Mô phỏng riêng lỗi mint và lỗi tạo offer sau khi đã xác nhận tiền thắng. Kiểm tra xử lý lại và đối soát trước khi hoàn. | Trạng thái cho biết khoản nào cần xử lý và NFT hoặc offer nào đã được tạo. Không hoàn hai lần hoặc vừa hoàn vừa cấp thành công cùng một tên. |
| F04 | Chốt phiên không có giá hợp lệ. Thử mint bằng kết quả của phiên đó. | Không có người thắng, không mint và không tạo offer. |
| F05 | Đặt thiếu một drop so với giá tối thiểu, đặt đúng mức và đặt đồng thời cùng một mức. | Chỉ giá hợp lệ theo thứ tự áp dụng trên ledger được nhận. Không ghi nghĩa vụ hoàn cho khoản bị từ chối. |
| F06 | Đặt giá trong và ngoài khoảng gia hạn, lặp lại đến giới hạn tổng gia hạn, rồi đặt đúng thời điểm hết hạn. | Hạn kết thúc khớp thời gian ledger và snapshot. Không thể kéo dài quá trần hay đặt giá khi phiên đã hết. |
| F07 | Theo dõi số dư khi giá mới vượt giá cũ, chốt phiên, rồi claim. | Tiền đang giữ và tiền phải hoàn không chuyển sang Treasury hoặc Referral. Chỉ doanh thu sau claim mới đủ điều kiện chuyển. |
| F08 | Claim rồi chuyển hoặc burn tên trước khi chạy quyết toán lại. | Bằng chứng claim vẫn quyết toán được đúng một lần. Chủ hiện tại không bị thay đổi bởi quyết toán. |

## Hồi quy trên cùng bản triển khai

| Mã | Thao tác | Kết quả cần xác nhận |
| --- | --- | --- |
| R01 | Nếu triển khai Hook text gộp, đặt, sửa và xóa text chuẩn và custom trên tên gốc và Subname đã tồn tại. | SDK quy đúng kết quả về hash của Hook gộp. Xóa đúng key và giữ nguyên các record khác. |
| R02 | Đăng ký tên đủ điều kiện qua link Referral rồi theo dõi đến lúc trả hoa hồng. | Khoản chi khớp cấu hình, đúng ví nhận, có bằng chứng thanh toán và không trả lặp. |
| R03 | So sánh dữ liệu các tên cũ trước và sau khi cài bản nâng cấp. Đối chiếu lại sau khi chạy các ca trên. | Chủ sở hữu, token ID, primary name và records của các tên nằm ngoài ca kiểm thử giữ nguyên. |
| R04 | Mint tên mới không cấp quyền issuer burn, claim rồi thử burn bằng issuer và chủ hiện tại. Thử chuyển qua `URITokenBuy` và `Remit`. Kiểm tra đọc và ghi khi chủ NFT khác chủ trong HookState, sau reconcile và sau khi burn rồi đăng ký lại. | Chủ native quyết định quyền sở hữu. Trong thời gian lệch chủ, Hook chặn ghi trái quyền và các đường đọc đã xác minh của SDK, dApp và indexer không trả record hoặc primary cũ. Có thể báo cần reconcile trong khoảng này. Sau reconcile sang chủ mới hoặc đăng ký lại sau burn, dữ liệu cũ không xuất hiện. Tạo hoặc hủy offer khi chủ không đổi phải giữ records. |

## Điều kiện chốt bằng chứng

Chạy `npm run hook:auction-gate -- <report.json>` sau mỗi lượt. Báo cáo gồm `networkId: 21338`, `account`, `installHash`, `hookHashes` theo thứ tự slot, và `cases` theo mã ca. Mỗi ca cần `status: "PASS"`, `observation` và `transactions` gồm các cặp `hash` và `result`. Ghi toàn bộ giao dịch cần cho từng biến thể, kể cả giao dịch trả `tec` theo đúng kỳ vọng. Chạy gate không kèm báo cáo sẽ liệt kê những bằng chứng còn thiếu.

Gate kiểm tra receipt trên Testnet, kết quả đã xác thực, tài khoản liên quan, thứ tự Hook hiện hành và khoảng thời gian không cài lại Hook. I06, I07, F02, F03, F04 và F08 có thể dùng method `candidate-wasm`. Dùng thư mục `candidate-wasm` cạnh báo cáo hoặc đặt `F03_WASM_DIR` tới thư mục chứa mười tệp `<handler>.wasm` của ứng viên. Gate so hash theo thứ tự cài, chạy lại các nhánh của từng ca rồi so kết quả với báo cáo. I07 xét hai thứ tự áp dụng giao dịch trên cùng trạng thái đã commit, trước callback và sau claim. F03 chạy riêng lỗi mint và lỗi offer. F04 kiểm tra cả vòng chưa có giá và giá mở bị từ chối. F08 dùng snapshot đã xác thực của vnws.xah sau burn để so số dư trước và sau quyết toán lặp. R04 giữ các biên nhận Testnet và bổ sung kiểm tra phân quyền trên hai snapshot đã xác thực trước và sau chuyển chủ. Gate kiểm tra owner theo keylet của đúng token và so toàn bộ namespace trước, sau lệnh bị từ chối. Các ca khác vẫn cần biên nhận Testnet theo quy tắc trên. Gate kiểm tra nguồn gốc của bằng chứng giao dịch. Các phép đối chiếu nghiệp vụ như chênh lệch số dư và trạng thái cần được thực thi và ghi lại trong từng ca trước khi ghi PASS. Gate không ký hay gửi giao dịch.

## Bằng chứng cần lưu

### Kết quả thử nguyên mẫu

- RPC `hook_validate` của Xahau Testnet chấp nhận WASM thử nghiệm của Issuance. Giới hạn thực thi tính theo trường hợp xấu nhất là 64.805 lệnh cho `hook` và 41.693 cho `cbak`. Cần đo lại sau khi bổ sung đường mint cho người thắng.
- Harness WASM local pass 215 ca, gồm 179 hồi quy và 36 tổ hợp cho nhãn dài 1–6 ký tự, hai đường đăng ký và ba trạng thái cấu hình (chưa đặt, tắt, bật).
- Nguyên mẫu dùng HookParameter để thử nhánh bật/tắt. Phần quản trị cập nhật cấu hình không cần SetHook, kết quả đấu giá và giao dịch mint hoặc hoàn tiền từ phiên thật vẫn chờ triển khai và xác nhận trên ledger.

### Giao dịch xác nhận của nguyên mẫu Issuance

Tài khoản riêng trên Testnet `rMKSYAsk7VjxxeVWagU3Ag9XiJH8oY3Gy2`. Tài khoản chỉ chạy Issuance và chưa cấu hình giá, vì vậy `pricing not set` chứng minh giao dịch đã đi qua chốt đấu giá tới bước kiểm tra giá. Luồng mint và claim chưa được kiểm bằng lượt thử này.

| Thao tác | Kết quả trên ledger | Hash giao dịch |
| --- | --- | --- |
| Bật chốt thử nghiệm | `tesSUCCESS` | `FC376F0031CAA732ABC7C5CFEAA640DF29C099FDD8562CF7B258ECFB57F4AEDE` |
| Đăng ký `a.xah` | `auction required` | `78D52E79409944D92ECAC4A89FDEA6A1D5DF6185DC7214DA43729B57FBF9E118` |
| Đăng ký `ab.xah` | `auction required` | `C078AA13D6FAE4BB91C53A8E61C32875AC2CD6CED5A186337E49F0519F158BEC` |
| Đăng ký `abc.xah` | `auction required` | `33ED721A610B9C4398637C98E215310ABCB86DCC60CB86882568FBD42EE8F6AD` |
| Đăng ký `abcd.xah` | `auction required` | `76A948D025C756920686FBF858DE5B3159D093A8559167158328F13303129847` |
| Đăng ký `abcde.xah` | `pricing not set` | `43CA81238A200F2222406D7E1AA81E0C4F4D8E1D86141B9F1A442C526FF1BB1D` |
| Tắt chốt thử nghiệm | `tesSUCCESS` | `9733585B43203EAF14091941EC4A184348DCA6FA0C9A0407D729FDEE369154F7` |
| Đăng ký lại `abcd.xah` | `pricing not set` | `23D2DF7807ED6BD2113D7864FB2C00C0C3CCC518C58E9290276E964713761B59` |

### Bằng chứng cho bản triển khai

- Ghi mạng, tài khoản triển khai, ledger và Hook hash cho đúng bản đang nghiệm thu.
- Với mỗi ca, lưu mã ca, giao dịch và trạng thái xác nhận, kết quả Hook, phí mạng và chênh lệch trạng thái hoặc số dư liên quan. Với mint, offer, claim, payout và refund, lưu cả hash của từng giao dịch và token ID nếu có.
- Với ca từ chối, kiểm tra trạng thái ledger để xác nhận không có tiền, NFT, offer hoặc payout phát sinh ngoài kết quả dự kiến. Ghi rõ ca chạy qua mô phỏng và ca có giao dịch đã được xác thực trên Testnet.

### Hồi quy trên chuỗi 9 Hook

Bản tích hợp gồm chốt tên ngắn thử nghiệm và Hook text gộp. Giao dịch cài đặt `350568A78FD36153ACFC9AD451052721478434B08A7DFC3976FEEBA8F24CEBA3` được xác thực. Giá và URI base đã cấu hình. Tên 5 ký tự `bcdef.xah` hoàn tất thanh toán, mint, offer và claim. Subname `hi.bcdef.xah` được mint và claim, sau đó đặt và xóa text qua Hook gộp. Root name cũng chạy được đặt/xóa text, set address, primary và batch profile.

`referralcase.xah` hoàn tất claim. Payout `D08F75272BC2F250C8A595EA36B089060F8742DD690E0E1458A68D1DE583F063` được xác thực với `tesSUCCESS`, trả 50.000 drops về ví giới thiệu. Metadata của payout có thông báo Hook `uncorrelated callback`. Kết quả xác minh lần này chứng minh khoản trả trên ledger, còn việc đối chiếu trạng thái callback cần kiểm riêng.

Kiểm tra quyền burn tại ledger 14992970 trên token đã claim `BDF924C6A38EE5B10FAC2C806F7BE3D47EBA3D154956FC107355453C0F6D0871` có `Flags=1`. Mô phỏng issuer burn trả `tecHOOK_REJECTED` và `only token owner may burn`. Mô phỏng cùng thao tác bằng ví chủ sở hữu trả `tesSUCCESS` và `burned`. Hai giao dịch burn này chỉ mô phỏng.

### Giao dịch cấu hình Auction Hook

Auction Hook quản trị được cài vào slot trống của chuỗi tích hợp bằng giao dịch `627AD54008C45129D0EC07E9578620647EB7497119DF6514D6A245159941D32F`. Đối chiếu sau cài cho thấy hash của 9 Hook khác giữ nguyên.

| Thao tác | Kết quả | Hash |
| --- | --- | --- |
| Admin gửi thời lượng bằng 0 | `tecHOOK_REJECTED`, `invalid auction config` | `0BC38FC8ADCA6447F151F65A3699CF80766E6D0371841266BCF385264126B86E` |
| Ví thường gửi cấu hình hợp lệ | `tecHOOK_REJECTED`, `owner only` | `57B8DF65BEAC2E6EDE2E91080827F841AF45CBDB5CF71F65488E8BA2152C8906` |
| Admin ghi cấu hình bật, phiên 120 giây | `tesSUCCESS`, đọc lại HookState khớp | `6A81BD163D65B9F2F1E94856EAF5B79066461C92DCA836F02AD57DFEF643D7A1` |
| Admin ghi cấu hình tắt qua Invoke | `tesSUCCESS`, đọc lại HookState khớp | `80B5D537228A12777BCB092858D0BB9E41749523D1AB776BB1475E02E520C694` |

Các giao dịch trên thuộc bản thử cấu hình version 1. Bản tiếp theo nối Issuance vào HookState và bổ sung lựa chọn độ dài theo version 2.

### Cấu hình theo độ dài và Issuance đọc HookState

Giao dịch cài đồng thời hai Hook version 2 `67E459936A8FC495823511041AB105C40CBA7C6CCAACF733AFC7C270349A6637` đã xác thực. Các thao tác cập nhật cấu hình bên dưới là giao dịch thật. Các phép thử đăng ký dùng mô phỏng RPC trên trạng thái đã xác thực.

| Cập nhật cấu hình | Hash Invoke | Kết quả mô phỏng đăng ký trực tiếp |
| --- | --- | --- |
| Mở nhóm 4 | `8561041178250DE9DC7AD9BB88F826EEF633F18EDDE6152605846BCA8A09A94A` | Chặn tên 4 ký tự. Tên 3 ký tự đến bước mint. |
| Mở thêm nhóm 3 | `BAECBDABDD70F144CA26DD2573CD0776D5243011E4B513F3C398CED378C0789D` | Chặn tên 3 và 4 ký tự. Tên 2 và 5 ký tự đến bước mint. |
| Thử cấu hình có bit thứ 5 | `6B76547C2CAA455D16EAB5827D844B6C2B58F49A2B1CBE09D29BDA5713FABEDC` | `tecHOOK_REJECTED`. Đọc lại HookState xác nhận cấu hình giữ nguyên. |
| Tắt mọi nhóm | `B151371AEB2DCB52B93C59B958A8C2645819D2F3F3EADE2D7D25E3F862DF4CE7` | Tên 4 ký tự đến bước mint. Testnet thử nghiệm đang ở cấu hình này. |

Luồng bid, chốt, mint cho người thắng và hoàn tiền vẫn chờ triển khai lên ledger.

### Nguyên mẫu nhận bid

Biên dịch Auction Hook với `XAHAUNAME_AUCTION_BID_PROBE` tạo bản kiểm thử cho Payment. RPC `hook_validate` trên Testnet chấp nhận WASM với 56.587 lệnh trong trường hợp xấu nhất. Chạy WASM local đã kiểm tra mở phiên đúng nhóm, giá dưới sàn, bid vượt đúng bước giá, mã phiên thiếu hoặc sai, issuer tự gửi bid và partial payment. Sau khi ví thứ hai vượt giá, session giữ bid mới, ghi khoản hoàn cho ví cũ và doanh thu vẫn bằng 0.

Cờ build mặc định tắt đường nhận bid trong khi các giao dịch chốt và hoàn tiền còn đang triển khai.

### Bid thật trên Testnet

Tài khoản thử cài WASM nhận bid tại giao dịch `D265C3453A98021D4F3AB06A6403B69F155257B382BB24F1DA69A6A95E4C1B1C`, sau đó mở nhóm 4 ký tự với phiên 120 giây.

| Ca | Kết quả đã xác thực | Hash |
| --- | --- | --- |
| Bid `qvb.xah` khi nhóm 3 đang đóng | `tecHOOK_REJECTED`, không đổi HookState | `257BAE7925641FAB71B725D9D70D37269E958F44F7A6119BA542DB8A291282EB` |
| Ví A mở `qvbx.xah` với 1 drop | `tesSUCCESS`, `auction bid accepted` | `A30EFF744231BF377ABCB0BD6614EE919EFD839868F9151953301F4B2B299F9B` |
| Ví B đặt bằng giá dẫn đầu | `tecHOOK_REJECTED`, không đổi HookState | `0358475EBA5791CB00406FB8FF83C1B5EC008AC738AE7E3A7F7844514D3DD903` |
| Ví B đặt 2 drops | `tesSUCCESS`, `auction bid accepted` | `E4C678D481C8294BECB75CF0E6A468A4BA93E8A2B0E6B691D488DA73EC335AC6` |

HookState đã xác thực ví B dẫn đầu, giữ 2 drops, ví A có 1 drop chờ hoàn, doanh thu 0. Đã tắt mở phiên mới bằng giao dịch `48096DA8E158B7A38DFF6E0565CBC0E59552C9F0A95D4A40F1CA254C30C51E1A`. Bản thử chưa có đường hoàn tiền, mint tên thắng hoặc khóa đăng ký trực tiếp theo từng phiên khi nhóm đã tắt.

### Chốt phiên và giữ chỗ sau khi tắt nhóm

Bản tiếp theo được cài bằng giao dịch `BA07D4E476991F0CECF309C6DDED2AAA315B9854FD413826B8EC8025E044DC0F`. Phiên `qvbx.xah` từ lượt bid trên được giữ nguyên để tiếp tục kiểm thử.

| Ca | Kết quả đã xác thực | Hash |
| --- | --- | --- |
| Đăng ký trực tiếp khi nhóm đã tắt nhưng phiên còn nghĩa vụ | `tecHOOK_REJECTED`, `auction name reserved`; không thay đổi HookState, không tạo URIToken hay giao dịch phát sinh | `AAF1660B9DD657774E8C3430C281C7B0D9DB2B5190668DC1BFCDEF42A5800926` |
| Đặt giá sau giờ đóng | `tecHOOK_REJECTED` | `9F4A57088CBCC604BDA2BB9D6894E07A33E09386751D13566E3B827A9984E08F` |
| Chốt sai mã phiên | `tecHOOK_REJECTED`, `auction round changed` | `F18BB3CDAD0892A5EFE93B8A9A994A600AA9FBEAF684CEFB93D1D498BD53EE50` |
| Ví không thắng gọi chốt | `tesSUCCESS`, `auction winner fixed`; người thắng giữ nguyên là ví B | `2CB176F48AC589571DC478CF27B356C997CCA5AFA117A71C50012EAEE648AA3C` |
| Chốt lại cùng phiên | `tecHOOK_REJECTED`, `auction active or already closed` | `B157DBE66BFCB2A242C1EF5F0A849FF0DE4C77B4A3B0C7076772BE53F22AB316` |

Sau chốt, HookState giữ 2 drops cho phiên, 1 drop chờ hoàn và doanh thu 0. Bản thử xác định người thắng từ bid đã xác thực. Mint cho người thắng, claim và chi trả khoản hoàn vẫn chờ triển khai.

### Mint, claim và hoàn tiền trên Testnet

| Ca | Kết quả đã xác thực | Hash |
| --- | --- | --- |
| Ví thua yêu cầu mint | `tecHOOK_REJECTED` | `CE1FF7EB358293A288B921B3D6AB3A7BF8687ABEC7A6DBD9AD2FA1968C4B14A4` |
| Ví thắng dùng sai mã phiên | `tecHOOK_REJECTED` | `785B5567D66ED698F900EE691D12FEAD81CCEDC01A48A5C862177A768C91B263` |
| Ví thắng yêu cầu mint `qvbx.xah` | `tesSUCCESS`, offer giới hạn đúng ví thắng | `4AE31A4896BF323741B6434D6A11FB5206308D520E06D87897136753F5CD30AF` |
| Ví khác claim offer | `tecNO_PERMISSION` | `8D82928FE00EF601E19D3C0350CBA33C13CFD7BA798060E5059EC6C0082C0B08` |
| Ví thắng claim | `tesSUCCESS`, native owner là ví thắng. Token thử có Flags=1 | `D1B833041EDB4A7805F75F8258512C741FAEBDD352F2A9A89CBC5BF6E3074A6D` |
| Yêu cầu hoàn bằng ví không có credit | `tecHOOK_REJECTED` | `528A81863E9CCC02345D35E0411316C48C0E784D3E00FA3C7573E901F6314B3A` |
| Payment hoàn về đúng ví thua | `tesSUCCESS`, `auction refunded`, 1 drop | `87F307C0FE7582397E554644B2D81907864C75FC0367AF169DA2427F6311ACE5` |
| Yêu cầu lại khoản đã hoàn | `tecHOOK_REJECTED`, `no auction refund credit` | `31F19E4BAC20FD0C6BA5D51E969A1330CFBA711D3E76BDDC9D7C7E0769D40E16` |
| Ví nhận từ chối Payment hoàn | `tecHOOK_REJECTED`, callback khôi phục 1 drop credit | `8A227D6491F48EF6ABDDABC0B4E4C67A9ED586805486BF5E00C1E445EFD0BFC0` |
| Bỏ Hook từ chối và thử hoàn lại | `tesSUCCESS`, nghĩa vụ hoàn giảm về 0 | `5DA02061002ACED09DC3C078805790860B8CC406E96B1C7AD700FC805937DFF0` |
| Ví thắng từ chối offer của `qvby.xah` | `tecHOOK_REJECTED`. Token giữ ở registry, số dư giữ nguyên. Callback báo `zero refund requires recovery`. | `6C0BAFAC441DD99A32B3F8F17EA1897502B13B16AA5F636702EF314A51266C44` |
| Yêu cầu mint lại sau lỗi offer | `tecHOOK_REJECTED`, không phát NFT thứ hai | `2A169756A53AF97572B29DFE26CC3C22B8A93E23920D401D72AF65D5B4E166CF` |

Ở lượt này, hai phiên vẫn giữ nguyên số tiền thắng trong sổ đấu giá. Đường khôi phục khi mint hoặc offer thất bại chưa được triển khai.

### Quyết toán sau claim

Một Hook quyết toán độc lập được cài tạm trên tài khoản thử bằng giao dịch `9436C13BE8EA0ABE72C24192E4C3CB0778EE5A623509584AC80CC02D58EC310C`. Hook kiểm tra mã phiên, trạng thái mint, root và chủ sở hữu native của URIToken trước khi ghi doanh thu. Sau lượt thử, đã khôi phục Claim Hook ban đầu bằng giao dịch `87D51270717802E641DD5E0CFAE6C60FDF1D93A0D4DE301AFD3584199E66D43E` và xác nhận thứ tự cùng hash của cả chuỗi khớp trước thử.

| Ca | Kết quả đã xác thực | Hash |
| --- | --- | --- |
| Quyết toán `qvby.xah` khi offer thất bại | `tecHOOK_REJECTED`, `auction claim not recorded` | `A75E9088607B500E02E7CE32B5884E3B4A7713C5340CB17E5FDE55BBB7CF8EBF` |
| Quyết toán `qvbx.xah` bằng sai mã phiên | `tecHOOK_REJECTED`, `auction round changed` | `5AEB61FAEBF7A56B367F9150526FED5FC1D8F81E7E408D2063934BEAA0F7996B` |
| Quyết toán `qvbx.xah` sau khi đã claim | `tesSUCCESS`, `auction proceeds settled` | `DC4511B2F83447F7959F9C2F901EC5C3EBF885A74155347FDF81854E6BF07524` |
| Gửi lại quyết toán | `tecHOOK_REJECTED`, `auction has no outstanding award` | `436882543148C942D1108D150AFA18AFF0535085A83A70811049961BA27ADBD5` |

HookState xác nhận `qvbx.xah` đã quyết toán, doanh thu ghi sổ 2 drops, `qvby.xah` vẫn giữ 2 drops và nghĩa vụ hoàn bằng 0. Không chuyển XAH tới Treasury trong lượt này. Bản ghép vào Auction, Claim hoặc Admin Hook chưa qua guard validator do độ sâu khối WASM. Bản độc lập chỉ kiểm chứng quyết toán khi người thắng vẫn còn là chủ sở hữu đang được ghi nhận. Cần nối bằng chứng claim vào luồng chính để xử lý trường hợp tên đã chuyển hoặc burn trước khi gọi quyết toán.

### Khôi phục offer của phiên thử nghiệm

Sau khi kiểm tra receipt offer thất bại, NFT vẫn ở registry, không có offer đang mở và HookState ghi đúng ví thắng, registry thử nghiệm đã tạo lại offer giá 0 chỉ cho đúng ví thắng. Giao dịch tạo lại offer `ABB3475CC1E9E4075BE294D6F94A735D540BA59B9C4B3CB41013DED8491B7D11` và claim `6CCE3B0B45A20B300E50ABAEE309939C4A76E2EA3BF1FF5680F2BFAD3751DF46` đều được xác thực thành công. Ledger vẫn ghi cùng token ID `C85DEE1932D24DBC246701B60A9209836F2223B50059FD8F39C18B2C7B3695BF`, chủ sở hữu là ví thắng. Đây là thao tác khôi phục có chữ ký registry trên Testnet. Đường phục hồi tự động, lỗi mint trước khi NFT tồn tại và quy trình hoàn tiền cho người thắng chưa được xác nhận.

### Claim, burn và quyết toán từ bằng chứng claim

Phiên `qvbz.xah` mở bằng giao dịch `EE6B870399DD9CBF8D92CB5B52A99A3FE717FFF7A6BC7A2DC41829FFF7B4EB73`. Bản Claim và Auction ghi bằng chứng đã qua `hook_validate` và được cài cùng nhau cho lượt này.

| Ca | Kết quả đã xác thực | Hash |
| --- | --- | --- |
| Ví thắng claim NFT | `tesSUCCESS`, Hook ghi bằng chứng gắn với token và mã phiên | `23D3E589769D0EAF6DC22FA6D04B789CE6AB31C5461D1C5F9412E1B8FDF8FD68` |
| Ví thắng burn NFT | `tesSUCCESS`; object URIToken đã biến mất, bằng chứng claim vẫn đọc được | `8DA8827C712CC2634ACCC1357DADCFC0A2273340F0A44C8C2D367CF2E8791306` |
| Quyết toán sau khi burn với sai mã phiên | `tecHOOK_REJECTED`, `auction round changed` | `BE5DD3CA42BDB422F9F79191D883D75FC287628E4E2D9FD293A9EB14550B5317` |
| Quyết toán đúng phiên sau khi burn | `tesSUCCESS`; tiền giữ giảm 1 drop, doanh thu ghi sổ tăng 1 drop, nghĩa vụ hoàn giữ nguyên | `25FA7457F61D32914B2FDB0D492E25557A876B68E9E798445A29F0E86C9DB2F3` |
| Gửi lại quyết toán | `tecHOOK_REJECTED` | `2B555F62ADF62D4D9FB63BF02C08BBC5C795296AA8C28B108CF1EBADAD199C26` |

Quyết toán của lượt `qvbz.xah` dùng Hook độc lập cài tạm vào slot Admin. Giao dịch `92DB71A3E3D462D5EF885DEF7097469EAF001BF19295A096ACF70AD66EEB3B5F` khôi phục Admin Hook. Kiểm tra sau khôi phục xác nhận thứ tự và hash của cả chuỗi khớp snapshot trước ca quyết toán.

### Quyết toán trên cùng bản tích hợp

Admin Hook được biên dịch bằng cách giữ hai đường xử lý riêng trong bước tối ưu rồi inline trước khi làm sạch WASM. Kết quả qua `hook_validate` với 46.468 lệnh, chiếm 7.166 byte. Lệnh tái tạo là `node hook/toolchain/build-auction-admin.mjs <toolchain-directory> <output.wasm>`. Hash tái tạo `C82F8076F8AA36F937DDE56D37E03C1C9A0E4A2CCA325BDA7513C747F856576D` khớp bản đã cài trong giao dịch `B157E9C0D0CD24D97853565ABB9B84A636BBD6524F1BFCBEE5C210FA95C6BA07`.

| Ca trên `qvca.xah` | Kết quả đã xác thực | Hash |
| --- | --- | --- |
| Quyết toán khi offer mở, trước claim | `tecHOOK_REJECTED`, `auction claim not recorded` | `B11B99625A9282C0641422306D2F4F13AEB510D1441A547B6E65758A6D0BF88E` |
| Ví thắng claim và ghi bằng chứng | `tesSUCCESS` | `DB51CF5C19E8A9AA8786405ADEF9D0BC432CEC4082CC2BFAAB585CC7C484818D` |
| Ví thắng burn NFT | `tesSUCCESS`, URIToken không còn và bằng chứng claim vẫn khớp | `B1BC9ADFF9DF300BCFA1DFCBE50AE3A0CE9D7A7E5979723865B24898DFF54785` |
| Quyết toán sau burn | `tesSUCCESS`, khoản giữ giảm 1 drop và doanh thu ghi sổ tăng 1 drop | `BA597B76D2415A84A70BC1FC8A7E2AE98183C93D63C7FFE6FA5347F0F74F1227` |
| Quyết toán lại | `tecHOOK_REJECTED`, `auction has no outstanding award` | `3E655F0BC358FCE09DA4E107FA9E834C43BF5AB52452EB71DC70378BD9667FC2` |

Cả 10 Hook hash giữ nguyên từ lúc cài bản tích hợp đến khi kiểm tra số dư sau quyết toán. Bộ hồi quy WASM local dùng Admin và Claim của bản thử pass 179/179 ca.

Nhánh chuyển nhượng của F08 cũng pass trên cùng bản tích hợp. Ví thắng claim `qvcb.xah` tại `7F78BF66EECB193214B6B356CA516F606DE8FD9FD07F94ECA4A1EFFD2547E9AC`. Ví thứ hai nhận NFT tại `8E3C46F57419042A4C95FC1A7D62F6695E845F12116AF1AC65F5C1EED22C0648`. Quyết toán sau chuyển tại `ECED5679D7925909F8F8EEE6E3036FC5069267FBB15740A382DF57319EDCC105` ghi doanh thu 1 drop, vẫn giữ quyền sở hữu của ví thứ hai. Giao dịch lặp `8ABD5012F51A80759F6B6507D528065D992E692080FF6ADD6F7FA8C6A0283453` bị từ chối. Đặt bảng giá và URI base của Admin Hook cùng bản build đều pass bằng giao dịch thật `455D4F4941B31046AE7E018FE0D9B9665C9C0A870D71D6B351FECE3FE280545B` và `599FCDC9FA85C7F0669803EAE84E0E0C1558EFFD9FC3DD10174497A755F05339`.

### Mở từng nhóm và đăng ký trực tiếp trên bản tích hợp

Các nhóm được mở lần lượt bằng giao dịch thật trên bản cài `B157E9C0D0CD24D97853565ABB9B84A636BBD6524F1BFCBEE5C210FA95C6BA07`.

| Ca | Bằng chứng chính |
| --- | --- |
| A02 và A07 | Cấu hình riêng nhóm 4 xác thực tại `94B8974F645EF821C0C30BE7908A275C0238E9B4E241A0B1076CA63278335717`. Tên 4 ký tự bị chặn, tên 3 ký tự claim được. Thêm nhóm 3 tại `D2416919096308D7845AD731B71701CE8382BDED86A5A4A40F6C3B9C17AAF68B` chặn cả hai nhóm, tên 2 và 5 ký tự vẫn claim được. Mask ngoài phạm vi bị từ chối và HookState giữ cấu hình cũ. |
| I01 | Khi mở cả bốn nhóm, tám Payment từ hai đường công khai và quản trị cho tên dài 1–4 ký tự đều trả `tecHOOK_REJECTED` với `auction required` và không thay đổi HookState. |
| I02 | Tên 5 ký tự `zqvab.xah` và tên 6 ký tự `zqvabc.xah` thanh toán, mint, tạo offer và claim được khi đấu giá mở. Hash claim lần lượt là `1C2CEA26453BD13745E51FE8CCB6660C5F3A3345BEA8DADA03FC757CDA5374E9` và `2B375A2F54EBCB4D522128F157CCA8E906BE4D1C539811D8EEB8EFEA70431CE2`. |
| I03 | Sau khi tắt đấu giá tại `DC8B7E0C479539F3219C8C8B376CADD7BDD2D3E551E6437FCD8C7A64EB280E5A`, `zqva.xah` claim được tại `3B6A9B599F6C7BA0047EFA24A47DC9E1592263687394D8FA75F6F1EA2CF39B64`. Token đối chứng `qvcb.xah` được đọc lại và có dữ liệu khớp snapshot trước thử. |

Các kết quả này thuộc bộ hash trước lần cài bổ sung khôi phục offer. Cần chạy lại trên bộ hash dùng để chốt phát hành.

### Ví thắng tự thử lại offer trên bản tích hợp

Admin Hook có đường thử lại offer được cài bằng giao dịch `FC0309A1CAB5850DF26FC68FE5C32BE6613FA4E6205E1FD8CE18073A19506749`. Admin dùng `HookCanEmit` cho `URITokenCreateSellOffer`. Bản WASM quản trị qua validator với 58.100 lệnh. Phiên thử là `qvcc.xah`.

| Ca | Kết quả đã xác thực | Hash |
| --- | --- | --- |
| Offer đầu tiên thất bại | `tecHOOK_REJECTED`, callback ghi yêu cầu khôi phục | `5D74CDF098B884D0B5C49540761C99F83FC885448CB00191F2122AE07EE6B1D3` |
| Ví sai thử lại | `tecHOOK_REJECTED` | `68C54ACD6EEF89F27BA421A157417326395BAE4A6798B1375E32DDEE0295EA5D` |
| Ví thắng dùng sai mã phiên | `tecHOOK_REJECTED` | `A314B883F7A587E9847671C7DED5F3B9529D7C5EF4841780B85CD7024C44028D` |
| Thử lại khi ví thử vẫn từ chối | Offer thất bại. Callback phục hồi quyền thử lại và số dư giữ nguyên. | `2B080D73A397A088036BB15D637B9112EC9316C847E89A997F71A740125D105C` |
| Thử lại sau khi gỡ Hook gây lỗi | Offer giá 0 dành đúng ví thắng, trên cùng NFT | `A00BA2B4690D9DD39188B77A555EB47FB570A42530ADFFDA0AF87FA88E49FB0E` |
| Thử lại khi offer đã sẵn sàng | `tecHOOK_REJECTED` | `E214E4821E9A782B3A810C9749F914637A668726158FE4B694CDAFDA23F4E724` |
| Ví thắng claim và quyết toán | Claim `tesSUCCESS` tại `8017D56A0DFA3C82D19A76A6DC837CD155CF532F4CCDD5FDCA85FB7A75F638DB`. Quyết toán ghi đúng 1 drop doanh thu. | `75DD2FD81060112EF905A427BB0434112BD61ED4844FE742F096FD019DE6C888` |

Ví thắng ký yêu cầu thử lại. Registry không ký giao dịch tạo offer cho lượt khôi phục này. Các ca lỗi mint trước khi NFT tồn tại và hoàn tiền cho người thắng vẫn cần bằng chứng riêng.

### Thử quyền burn ở cấp ledger

Issuance với `XAHAUNAME_NATIVE_OWNER_BURN_PROBE` được cài trên Testnet tại `2FDC7157E3B6B0E7948DA68745C1C794B939F2C03E9A5AC97C555BD0914E5222`. Token `nbflags.xah` không có bit issuer-burn. Lượt thử xác nhận các kết quả sau.

| Ca | Kết quả đã xác thực | Hash |
| --- | --- | --- |
| Người đăng ký claim | `tesSUCCESS`, registry ghi đúng chủ | `D1495486208605B0B24FC80F60657F72900586BA2ECCEA3213BC680F29D9BDD3` |
| Issuer thử burn | `tecNO_PERMISSION`, không có Hook thực thi | `A5B62D9BCE6C20226805BD0B2A652A89C0613AC15981926A10DAD95ECC1E6084` |
| Ví thứ hai mua qua `URITokenBuy` | `tesSUCCESS`, đổi native owner. Root vẫn giữ chủ trước giao dịch và Hook registry không chạy. | `CE28FCF8F57CD2D4137251F6022FDA53099D0216B63F545298706EF7EC2C5D77` |
| Ví thứ hai chuyển token qua `Remit` về ví đầu tiên | `tesSUCCESS`, Hook registry không chạy | `7DB75EFEFD0E878F4D64584DF5229748F794ED2780DD8EFB2D328ADD9658EC24` |
| Chủ hiện tại burn | `tesSUCCESS`, root đã được dọn | `9E8CD00628B72F4B4244859196CB0EA806CCBB7DD4C52A6C2C9C120E922021BC` |

R04 chưa pass vì sau chuyển nhượng giữa hai ví, registry có thể giữ chủ cũ. Hai giao dịch chuyển thực tế cho thấy không thể dựa vào việc Hook của issuer được gọi khi bỏ bit issuer-burn.

Bản Admin `--mint-reset-probe` đã qua validator với 60.544 lệnh. Bản này thêm đường mở lại yêu cầu mint sau callback lỗi và sau khi xác nhận không có NFT, root, offer hay hoàn tiền đang tồn tại.

### Vòng thử phục hồi mint

`hook/test/auction-mint-reset.cjs` chạy với bản Admin mint-reset đã được chuẩn bị bằng `hook/test/prepare.cjs`. Harness WASM đã pass sáu ca từ chối (sai ví, sai phiên, có NFT native, có root, có offer, có khoản hoàn đang xử lý), cùng ca reset hợp lệ và ca gửi lại. Số tiền giữ cho phiên không thay đổi.

Trên Testnet, thử chặn mint phát sinh bằng Admin Hook không tạo được lỗi mint. Giao dịch mint `5F0491B55D2BF1D0A36F1A3CA445AA83FBBCCFE2ED7186043499D26D3B4663F1` vẫn `tesSUCCESS`. Công tắc gây lỗi và mở phiên đã được tắt tại `24F4D9914D949EE63A40C772275A2FCE658972066C9B4E6D511B5D08BB4647FA` và `DEF79988A97AEE139C98DD4CA0BC1168C340987EF403D838915430FAF5A41D05`. Lượt này không được tính pass F03.

Lượt tiếp theo tạo một URIToken thử trùng URI của `qvce.xah` trên registry Testnet riêng. Cả vòng dùng cùng 10 Hook hash từ bản cài `CEA3B44EAF12E60CB286C2F8620FC76441093C9C23B1EBD1176D76ED4BC7A79C`.

| Bước | Kết quả trên ledger | Hash |
| --- | --- | --- |
| Mint phát sinh gặp URI trùng | `tecDUPLICATE`. Callback ghi trạng thái lỗi mint. | `7E78EB3FF0B39316CA76D3139DA6B3914D023F3DD8B993CA7518FF597C245F5A` |
| Đề nghị reset khi NFT thử còn tồn tại | `tecHOOK_REJECTED`. Sai ví và sai mã phiên cũng bị từ chối riêng. | `81200A8D1CD2F5177FD79AB3296DD0C6BA993A5DA7EB51A3DC47EE62026BD7EE` |
| Registry burn NFT tạo riêng để gây trùng | `tesSUCCESS`. Đối chiếu object đã biến mất trước khi reset. | `BAF2405E57E9ADE82FAC6B5E223002DCF1522D5BAE9B2CBD6462791E23B13BA4` |
| Ví thắng reset yêu cầu mint | `tesSUCCESS`. Khoản giữ không đổi, reset lặp bị chặn. | `5B61815BEC2FC182A7478932783FFE0B163614D4F60E9F16DC86A1383DDDF233` |
| Ví thắng mint lại và claim đúng token ID | `tesSUCCESS`, native owner khớp người thắng. | `E2F4AEC75B5FAA3E96EB00C39BE9F0995ABA7A93FDE1CA2CEB41C97FFFCE95EE` |
| Quyết toán sau claim | `tesSUCCESS`. Khoản giữ giảm 1 drop, doanh thu ghi sổ tăng 1 drop. | `14AE46CE763BC6C31C15E0214ABCBC75095A19BCCCE9CEAFC9004495FBEF4880` |

Đã tắt mở phiên tại `1315A8C8A9CC90B01EA6EA0018E8657C421E7F657C4B85DC2182FD7B5E3B8A4D`. Lượt này xác nhận nhánh khôi phục mint của F03. Các đường khôi phục khác vẫn phải chạy trên đúng bộ hash chốt phát hành.

### Đồng bộ không cần quyền registry sau chuyển nhượng native

Thử trên `nbrelay.xah` không có bit issuer-burn, với bản Issuance thử tại `170F06A1758D7E3BDEBFEB2120402B1F1CFD1039F1F97110A4BAE249CD5513A9`.

| Bước | Kết quả đã xác thực | Hash |
| --- | --- | --- |
| Chuyển qua `URITokenBuy` | NFT đổi chủ. Root tạm thời giữ địa chỉ cũ. | `C10E2574D21DA3CE228E8919A98179A8B55AB22EBE4A84B2585937770E3C66C7` |
| Chủ cũ thử sửa text trong khoảng lệch trạng thái | `tecHOOK_REJECTED`, `native owner mismatch`. | `AECFFD7E2708B92746F510E71FD5890EF648C9D4D501D561AF73EDFD2CCAA40A` |
| Chủ cũ gửi `reconcile` sau Buy | `tesSUCCESS`. Hook ghi đúng chủ native và xóa text cũ. | `CF0611D1CB68E81FDD75CDC4A4F6A95E932D2E8ABF1558F82FEE7C2C93B3711A` |
| Chuyển lại qua `Remit` | NFT đổi chủ. Root tạm thời giữ địa chỉ cũ. | `E4E11A3ADC807E59B0702DAE4F75D824F2202DF14A28D39BC60333BA89AF6F91` |
| Chủ cũ gửi `reconcile` sau Remit | `tesSUCCESS`. Hook ghi đúng chủ native và xóa text của lượt sở hữu trước. | `DE26325650B281C6140EF1B3E01161419CDD49D381107CF4D44F73437FD54DEF` |

Hai Invoke dùng ví thường, không dùng chữ ký registry. Kết quả chứng minh có thể sửa lệch trạng thái bằng một giao dịch dựa trên quyền sở hữu native, đồng thời chỉ ra khoảng thời gian giữa hai giao dịch. R04 vẫn chờ vòng phát hiện và đồng bộ sau chuyển. Đã khôi phục Issuance trước lượt thử tại `F2D4433C72CB2C67414AC1619D4181F7F66073E2E649DC03B8A8B01FD250D946`, đọc lại đủ 10 hash khớp bản trước thử.

SDK `syncNativeOwner()` đã kiểm chứng trên token `nbrelay.xah` sau Remit `F6424007B8E01C9FFFE92DBC13CE2AE84AE3F271B69E6DB4E7A3EF787A3A3280`. SDK phát hiện lệch chủ, ký đúng một Invoke `F70691DB9AD4A0A23698AE78776FE8E54F0D6A36979CC9EC75F1F47F96E57CAC`, đọc lại đúng chủ native và bỏ qua lần gọi lặp. Cả 10 Hook giữ nguyên trong ca này. Việc gọi SDK khi có giao dịch bên ngoài vẫn cần một tác nhân theo dõi hoặc một ví chủ động gọi.

### R04 — chuyển đi rồi quay về cùng chủ

Trên Testnet, ghi text cho `nbrelay.xah` rồi chuyển A → B bằng `Remit` đã xác thực tại `A854DE3F36F35FAC66EAF9B8460E92FADA338E36CDB496D046BCE68D2F17B5A7`. SDK nhận diện lệch chủ. Chuyển B → A tại `C42BB06769845C5668DE61FFDBA9F43B8EF3827C13D0E8B951C71FF2291AC637` mà chưa reconcile. SDK báo `claimed` và `describe(..., {verifyOwner: true})` vẫn trả text cũ. R04 chưa pass.

URIToken có `PreviousTxnID` trỏ đến giao dịch về A. Metadata giao dịch đó ghi `PreviousFields.Owner` là B và liên kết đến giao dịch A → B. Cần phân biệt lần thay đổi owner với lần thay đổi offer trước khi chọn cách lưu dấu mốc sở hữu.
Kiểm chứng tiếp trên cùng NFT. Tạo offer tại `B971E0A869BDA1D27E82F22A0B1DD9D7381466F8702DB2088722DCCA7A0108B9` và hủy offer tại `BA8F92D03805D2960B2ED4C55AA6F7C68B334CB1A31191595E4FB17B5BA87A29`. Cả hai giao dịch thành công, mỗi giao dịch đổi `PreviousTxnID` của token nhưng giữ nguyên owner. Truy ngược metadata đã xác thực theo token ID từ lần hủy offer cho thấy chuỗi hủy offer → tạo offer → Remit về → Remit đi. Chỉ hai Remit có `PreviousFields.Owner` khác `FinalFields.Owner`. Bằng chứng này xác nhận cách phân loại ở tầng đọc, chưa xác nhận cơ chế reset ở Hook.

Kiểm tra RPC `feature` cho thấy `fix20261005` đang bật trên Testnet (21338) và Mainnet (21337), amendment ID `2339E37C9DCD516CABC37FE91C4BBBFBA3EA152FD45331C3C18F183129AEF65F`. Mã nguồn xahaud `HookAPI::slot_set` trả `INVALID_ARGUMENT` cho đầu vào hash giao dịch 32 byte khi amendment bật. Đường đọc keylet 34 byte chỉ trả ledger object trong view đang xử lý. Vì vậy phương án dựa trên việc Hook tự truy ngược metadata bằng `slot_set` không thể dùng cho R04. Ứng dụng ngoài Hook vẫn đọc lại được bốn receipt bằng `node hook/test/ownership-history-testnet.cjs`.

### Tiêu chí R04 đang áp dụng

Sau khi chốt lại yêu cầu, ca A → B → A trước reconcile là hành vi đã biết: dữ liệu có thể còn hiệu lực khi NFT về chính ví được ghi trong record. Tiêu chí phát hành là cách ly giữa hai chủ khi owner native và owner của record khác nhau, cùng việc dọn dữ liệu khi reconcile sang chủ mới và khi burn. Các bằng chứng ở trên giữ nguyên theo thời điểm thực hiện. Chỉ đánh dấu PASS cho bản ứng viên khi các luồng này đã được xác nhận trên đúng bộ Hook hash.
### Ứng viên 10 Hook kiểm tra vòng đời

Cài lên registry thử nghiệm riêng, namespace mới, tại giao dịch `9ACF117AE04B684C380C470892C0AA7422BF027752136E44FB29E1F735A933F7`, ledger 15003690. Simulation và SetHook đều thành công; đọc lại đủ 10 hash đúng thứ tự. Đăng ký `freshcand.xah`, ghi text và primary, rồi chuyển qua offer có chỉ định ví nhận. Lần mua đầu trả `tecINSUF_RESERVE_SELLER`. Sau khi bổ sung reserve Testnet cho ví bán, lần mua `2F2F70E641EDBCF99CDFF3FEFD79BA243120224295028A96EC4BA7AF7AF762C0` thành công và Hook trả `transferred`. SDK xác nhận ví nhận là chủ mới, text rỗng và primary cũ đã dọn. Chủ mới burn tại `AEAE44EAECED1EF069F4FF5E978DD828B676D85C4CCC959F45AD404347ECCED9`, sau đó ví ban đầu đăng ký và claim lại tại `56B334590AEDEF301D094E8A3C49DE34540F5400A950F2B1C3591D7CC792540C`. Hồ sơ đã xác minh sau đăng ký lại không có text cũ. Đây là bằng chứng cho nhánh Buy, burn và đăng ký lại; chưa thay cho các ca Remit hay toàn bộ checklist đấu giá.

Trên cùng bộ Hook, cài referral 5% và mua `freshrefer.xah` tại `DD84220D4B55DF508532D5B3C7B0CA9E2E9E9C181BDF229AFE28838D523087D8`. SDK xác nhận giao dịch hoa hồng tự động `A8AB19B73895C0D6D444DF6AF0067EF003D09EC9668909827675BC6C80455014` đã validated, gửi từ registry đến đúng ví giới thiệu, đúng InvoiceID và 50000 drops. Claim thành công tại `0B0C877EA256AE2EFE617ED14BDED955CEA81868EAF7697A3C29780660EED1DC`. Referral trên namespace thử đã được tắt tại `25F7568C60A48EAB949AD7172714856BCE66FBA5A6D26C4942640B8E647EAF99`.

### Remit với Issuance không cấp quyền issuer burn

Bản 10 Hook đầu mint token flags 1 và từ chối Remit bằng `use URITokenBuy` tại `DB4607C3553655EE61E6D2AE24C154B61CC5EFC3320A9D30665E60D4E9CC70C7`. Cài lại riêng Issuance với cấu hình thử native-owner-burn tại `69DD45276957D0C9E10AE2711DE3060C4F671FCD190F9676D820AACA3B72D7ED`. Token `freshremit.xah` có flags 0; mô phỏng issuer burn trả `tecNO_PERMISSION`. Sau khi bổ sung reserve cho ví gửi, Remit `F01DF0761E108C8CAB13CFF923681A7DE189F33CBB9AB797556C9956A59B3942` thành công. Trước reconcile, SDK từ chối đọc hồ sơ đã xác minh do lệch chủ. Reconcile `A665528A7D43A13833282A5AD2B0E70236CF9C6CDF222D356D80F8B4788D595E` ghi đúng ví nhận, xóa text và primary cũ. Chủ mới burn thành công tại `D15980DFF3E197C735FA6EAC54E1DAA0A2F42D73545091B00540DAC154AF573D`. Hash Issuance đã đổi so với lượt Buy và referral.

Thử ghép bid, claim witness và quyết toán vào cùng Auction Hook. Validator Testnet từ chối cả bản tối ưu O2, Os và bản inline tùy chỉnh vì quá giới hạn 32 mức lồng khối. Các receipt hoàn bidder, chặn hoàn lặp, claim ví thắng và quyết toán sau burn từ những bản trước vẫn xác thực được qua RPC. Chúng chưa chứng minh tính tương thích với bộ Hook mới. Nhánh offer đăng ký lỗi và hoàn đúng payer hiện mới pass trong harness WASM.

### Hoàn tiền đăng ký ủy quyền khi offer lỗi

Trên bộ Hook sau lần cài `69DD45276957D0C9E10AE2711DE3060C4F671FCD190F9676D820AACA3B72D7ED`, ví A thanh toán 1 XAH để đăng ký cho ví B tại `17416AA946BE697EA476E51AF7D59E6B4762505F74572AFBCBEB97E3E02FDE92`. Hook thử trên ví B từ chối offer tại `2026807FEDA5898B8766B1775B9CE23BB5147870860F1D2F14A6C4038DA9ED4E`. Registry hoàn đúng 1 XAH về ví A tại `DEB92C2137A7CDA1E74C2E43B985CF2F589B159E7BAFF02A81ADEA25711B8EEB`. Truy lịch sử registry theo token ID thấy một khoản hoàn thành công. Hook thử đã được gỡ tại `20C159097D404F3352B9146ED7F577C5CAF046349771D4910C7BE4A03E18C899`, đọc lại ví B không còn Hook.

### Đấu giá tách quyết toán sang Admin, cùng bộ 10 Hook

Cùng ứng viên cài tại `8780647F58A4E291F46DC4B0E5018C195F3F69A9079FE2082ED0A2D35D9D1385`, ledger 15004073. Set-text và clear-text cùng một Hook; Auction dùng slot còn lại. Admin xử lý quyết toán và phục hồi, Claim lưu bằng chứng nhận NFT. Validator chấp nhận các WASM tách riêng. Kiểm tra ledger sau quyết toán thấy 10 hash giữ nguyên.

| Ca qvfy.xah | Kết quả | Giao dịch |
| --- | --- | --- |
| Đặt giá lần hai | Ví B dẫn đầu với 2 drops | `80CAC9DAAC493944AE806C6696207F15F354FBD26E27CCF65738BEAB693566C8` |
| Ví thắng lấy khoản hoàn của ví thua | Từ chối, không có credit | `0F952565D0932C470FBE7CC81DB0E722D64D5269E2591D40ECDB4361E6411CAD` |
| Hoàn vào ví thua | Đúng 1 drop, nghĩa vụ hoàn bằng 0 | `10259AFCF78641549F0B89FE3175D03A2B65B9D292BDC9C9DA24D1ADC650DA99` |
| Xin hoàn lặp | Từ chối | `DF2A57D29AAA1F42922258CBC2DB599F7D5C693802A5BC02187F57A7C8FE374B` |
| Ví thắng yêu cầu mint | Thành công | `89F057696D064D977B92BE222223D350D49C457B4D7A6038564FE7D4E4050BD5` |
| Quyết toán trước claim | Từ chối vì chưa ghi nhận claim | `56BAC3F6A328E796ACA1D3C316801C7C1CC4A606475E41C86AA55EF3D8EFC9F0` |
| Claim đúng ví thắng | Thành công; đối chiếu native owner và bằng chứng claim | `38ACAD00DF7A162AAD0825C9FF44AE1DCCD1251ABE7809F74FE2C5B3987FDB4A` |
| Ví thắng burn NFT | Thành công; bằng chứng claim vẫn còn | `E7B9EE42024D161ECCC2AB0E495E1B0D6228CBA8BE315A6384DB4FDB2815AED4` |
| Quyết toán sau burn | Khoản giữ giảm 2 drops, doanh thu ghi sổ tăng 2 drops | `05A87F04CF0BD44FBC5774EA40DB2FD5F5928FEF5536B77AB9DA49062994F5D5` |
| Quyết toán lặp | Từ chối | `EC486FD657395BE137B6AF92B62A90F5BC24AFD50C229AF3247FACB40A80ADD5` |

Đã tắt mở phiên mới tại `0E4C97C686875B5D84622D72AD3B3129A284AFFE07AB6294F7F45F74F1E52B7A`. Bộ WASM và manifest thử nghiệm lưu trong `hook/build/current/testnet-auction-split-candidate`. Đây là lượt xác nhận luồng đấu giá chính. Các ca phục hồi mint, offer và hoàn tiền đấu giá thất bại vẫn cần bằng chứng riêng trên đúng hash này.

Ca đăng ký ủy quyền cũng đã chạy lại trên đúng bộ 10 Hook này. Thanh toán `39A4D2152CE3189551F2FA4F0F6D866BDB9453770253B6C4278FCB9DE67C0636`, offer bị từ chối tại `AC68A351E68095FBE4ECA185842A9A8D311554CAA4C712F76FC1EEB36B1E3C4F`, một khoản hoàn đúng 1 XAH về ví trả tại `52CD7F306D6091E62728DC93138B09073BD871F5D4A1DEC8545FFD8E421F5333`. Đã gỡ Hook của ví nhận tại `EF0A6CBAAD492CE153F0DE469DB205B1347066796E3745F1FF6F9C604265157E`.

### Phục hồi offer đấu giá trên ứng viên 8780647F

Phiên `qvfz.xah` chạy trên đúng 10 hash của ứng viên. Offer thất bại để lại đúng trạng thái chờ phục hồi và khoản giữ không đổi, kể cả khi ví thắng thử lại trong lúc ví vẫn từ chối offer. Sai ví và sai vòng bị từ chối. Sau khi gỡ Hook thử ở ví thắng, thử lại tạo offer cho đúng ví, yêu cầu lặp bị từ chối và claim thành công tại `1227A6939668EECA6A4E7C08C58AAD4E1127985BC8B99FDD502BBCDEEE62A91F`. Quyết toán tại `1B4EC8629F894D55677C275DCE79088B2423E668FAD954B28017920B6AACA6EE` ghi đúng 1 drop doanh thu. Quyết toán lặp `2444D7EDA704102C953F5F27B8B651043BC65D00D997D5FA0D38A1AACAEC9E77` bị từ chối, không ghi thêm state. Đã tắt mở phiên mới.

### Phục hồi mint đấu giá trên ứng viên 8780647F

Phiên `qvga.xah` chạy trên đúng 10 hash. Mint phát sinh gặp URI trùng tại `45997B77D665F73D6BB803C4F14E6F33F0B59ABCAEBBAC9CFF798A9B71D3E095`. Reset bị từ chối với sai ví, sai vòng hoặc còn token gây trùng. Sau khi gỡ token thử, ví thắng reset tại `54E9F412F2DCE4BE66C95F1063303B0B1530940B487AA9156A58703BA97F4421`; reset lặp bị từ chối tại `330C5DD445DA333D2A2209394E023E913A6024225182A5129C4FB4C73B14DEB0`. Mint lại và claim đúng ví tại `7FBB43C73C5108BB9302B77E9A44D34BC2D6F782C70C2327E24DF6D055D996C1`. Quyết toán `085F7345C64DCADB7B95FCCB4C081B25E47F61E24315143ED9EF9A9ECBB81BC6` giảm khoản giữ và tăng doanh thu đúng 1 drop. Đã tắt mở phiên mới.

### Phục hồi hoàn tiền đấu giá trên ứng viên 8780647F

Phiên `qvgb.xah` chạy trên đúng 10 hash. Giao dịch hoàn 1 drop `2FDE2A9D86AF0B435C6BF38570F7B2690CF8372111476692FAADF6EEC18F7347` bị ví thử từ chối. Hook khôi phục đúng credit 1 drop và khoản thắng giữ nguyên 2 drops. Sau khi bổ sung reserve để gỡ Hook thử, ví thua thử lại. Giao dịch `01EBEE4F7459EDD1AC32DDBE2EC232D1DAD88ED4C23E006A41C974A2889E873C` hoàn đúng 1 drop, credit và nghĩa vụ hoàn về 0. Gửi lại yêu cầu tại `EBD6ABD61B210BABD85C3E6E126015E16A53080F46FC6471F284E797EBF438F2` bị từ chối. Truy lịch sử của registry theo hash giao dịch cha xác nhận đúng một Payment bị từ chối và một Payment thành công về đúng ví, không có Payment cho yêu cầu lặp. Đọc lại xác nhận đủ 10 hash không đổi. Đã gỡ Hook thử và tắt mở phiên mới.

### Cấu hình, giới hạn độ dài và dữ liệu cũ trên ứng viên 8780647F

A02: cấu hình bật nhóm 4 ký tự, tắt rồi bật đủ 4 nhóm; đọc lại từng thay đổi từ ledger và cuối lượt trả mask về 0. A03: ví thường bị từ chối tại `11197E5E00C8DF85CC63203031556CF755B12DBE2BF7673C20B737254D7DB73A`; cấu hình có bit ngoài phạm vi bị từ chối tại `FA62A06F63B8AC9886F363F6B65BE2C98CC9FFDA442BDFABE5F250BA7E79EF96`; mask trước đó giữ nguyên sau cả hai ca.

I01: bốn độ dài 1–4 đều bị từ chối cả qua đăng ký trực tiếp và qua đường mint của admin, đủ 8 receipt `auction required`, không có sửa HookState. Giao dịch mint admin gửi tới ví thử, vì giao dịch Payment tự gửi vào chính tài khoản bị tầng giao dịch từ chối trước khi tới Hook. F04: một tên không có bid hợp lệ từ chối chốt tại `91F0A8AF453918A59D68D8D35B5590D19B2BFE8353B197AEFE2F5BF2F0185556` và từ chối mint tại `8238B6580E6EC25D359559BFCA2CDD5568F77C52936D981A9C1D61DDD55273CC`.

Đối chiếu R03: cả 20 bản ghi của namespace tại ledger 15004072 giữ nguyên ở ledger cài 15004073. Hai token kiểm soát `freshrefer.xah` và `freshcand.xah` có cùng nội dung object trước, sau cài và sau các ca thử. Riêng root của tên kiểm soát được đối chiếu tiếp từ snapshot đã xác thực. Log chính sách nằm trong thư mục build ứng viên.

I02: Khi mask 15 bật, tên 5 ký tự claim tại `99E6E62FC02514788B5703ACCBCB37C038165719AE4E76504AF61B963DAE221F` và tên 6 ký tự claim tại `F5641A08D1D830E573C2FB38D2A5C639A40CC9B5A22660AB763C01E330C0EB6E`. I03: tắt tại `DBAB755B6D42E769E65C36367609435AA09C9ADDC1C17DFEB7AC420C291ACD50`, đọc lại mask 0. Lần đăng ký đầu thiếu số dư ví thử. Sau khi bổ sung XAH Testnet, tên 4 ký tự claim tại `5BA2C08FA6887A09947916C256CAE31E7538CD82DCD15A76FDF9AFCB8348AEBF`. Tên đối chứng giữ nguyên chủ và token ID. File `release-evidence.partial.json` trong thư mục build ứng viên gom 8 mục đã có biên bản đạt. Release gate còn thiếu 19 mục để chạy xác minh trọn bộ.

### Đối chiếu referral, hồ sơ cũ và người thắng trên ứng viên 8780647F

R02: Với referral 5%, lượt mua `ABDE8C493FD091B486C08C3A77F30C97B00FD9B06B3A57009A1E30DE13B42104` phát đúng một khoản trả 50000 drops tại `0B5EB76FCE6E129AD020D94BE20C58D7E61BF2DAD26E6C1D82F2472435DEB75D`. SDK xác minh ví nhận, Amount và InvoiceID. Lượt referral từ ví đã từng được tính `E254BAF3F2768A41EEA67586E8CAAC98D3973CEBCB58B7AA49931423885FC05A` ghi nhận mua nhưng không có payout thành công từ registry. Đã tắt referral sau thử.

R03: Hai tên đối chứng giữ nguyên object NFT, root, token mapping, chỉ mục text, description và primary qua snapshot trước cài, sau cài và sau các ca thử. Cả 20 state của namespace trước cài khớp ngay sau cài. Không có cấu hình đấu giá trong snapshot ngay sau cài. A01 vẫn cần bằng chứng đăng ký thường trong điều kiện chưa có cấu hình.

I05: Đối chiếu thêm receipt offer `79FA0DE7088BC5D597F8FA3531E3C54F0FE0D023EF5A245AA83A7FB096ACF15F`. Bid thắng 2 drops, yêu cầu mint và claim đều cùng ví, offer 0 được chỉ định cho đúng ví đó và cùng token ID. F08 đã có nhánh claim → burn → quyết toán đúng một lần trên lượt qvfy.xah.

### Snapshot phiên, bid đồng thời và Subname trên ứng viên 8780647F

A05: Phiên `qvgc.xah` giữ nguyên snapshot cũ khi giá mở 3→7 drops, bước giá 2→4 drops, thời lượng 150→90 giây, cửa sổ gia hạn 10→20 giây, trần gia hạn 20→40 giây. Phiên mới từ chối giá mở cũ tại `E91E2882ECE4A89FA5614BDFF5A2AA28C0174D7B04428777726B0CBBCF40BA34`, mở đúng giá mới tại `06C50A10AB21D9194B9C818638466864B250FC1CB4A3E34CD82772EEF773E129` và snapshot có bước giá, cửa sổ và trần mới. F05: bid thiếu 1 drop bị chặn, bid bằng giá mở thành công; hai bid bằng nhau gửi song song cho cùng phiên sinh đúng một thành công và một từ chối. Khoản giữ tăng 2 drops, nghĩa vụ hoàn tăng 3 drops và doanh thu giữ nguyên. Snapshot phiên khác không đổi. Đã tắt mở phiên.

R01: 12 lần đặt, sửa và xóa text chuẩn và custom trên `zqfya.xah` và `lab.zqfya.xah` đều được SDK xác minh bằng cùng hash Hook text. Đọc lại xác nhận xóa đúng key, giữ key còn lại. I04: Ví không sở hữu tên cha bị chặn mint. Chủ tên cha mint và claim thành công khi đấu giá bật. Giao dịch chuyển Subname `7A639432D98DACF357FB0ABC8EDD700EAA67CF342DA49DE7F583B753DAF84144` đã xác thực nhưng không có xác nhận Claim Hook, SDK trả `HOOK_NOT_EXECUTED`. Sau reconcile `74AE130056B3C069F98E9802864992483D473D849D276A875CC4DEC5D9AC9F25` ví cũ bị chặn ghi, ví mới ghi được và tên cha giữ chủ cũ. I04 giữ mở do luồng SDK chưa xử lý kết quả chuyển native đã thành công.

F01 cần kiểm tra rõ đối soát theo phiên. Mã hiện tại cộng credit hoàn tiền theo ví và callback gắn hash giao dịch phát sinh với ví và số tiền. Ca hai phiên cùng ví thua cần đối chiếu nghĩa vụ từng phiên bên cạnh số tiền tổng.

### Kiểm tra nhóm ký tự, tên giữ chỗ và sửa SDK chuyển Subname

A07 chạy trên ứng viên 8780647F với mask nhóm 4, sau đó nhóm 3+4. Mỗi mask chạy đủ độ dài 2, 3, 4, 5. Để phân biệt hai nhánh bằng giao dịch thật mà không tạo token, dùng giá thấp: nhóm bị giữ trả `auction required`, nhóm còn lại qua tới kiểm giá và trả `underpayment`. Bit thứ năm bị chặn tại `00417FE66E1F40D4DF0E120BBAAA557F80908CB2F8F28EAE3FC3C71432D97B2E`.

I08: Mở đấu giá cho tên đã có chủ bị từ chối tại `ABE3F3C4084183FCCC0E66FCAA43EDC3B8F5883BBD3DCC26C1D73C3245255383`. Đăng ký thường khi tên đã có phiên bị từ chối tại `117B79CEFB3BE044C033FBC67ECD876A022281F48FD4D226AEE7FCF70D93ACBA`. Root, token và snapshot phiên giữ nguyên.

I04: SDK đã sửa đường nhận chuyển khi ledger xác thực thành công mà không có Claim Hook acknowledgement. Chuyển lại Subname qua đúng một Buy `B2B8CC81726C6E3BD0336918219B9A4CDA5308D719D1B2263769A0353F959ED2`, tiếp theo là Invoke đồng bộ `333A9DB3E05FB8A836B23B80823D42FE84C87C1384A7CD6968573F8402F73D0E`. SDK xác nhận chủ mới, hồ sơ trống và chủ tên cha giữ nguyên. Tổng 129 test SDK đều pass.

### Đối chiếu release gate ngày 18/12/2026

Báo cáo của ứng viên cài ở ledger 15004073 có hồ sơ cho 18/27 ca. Đọc trực tiếp Testnet 21338 xác nhận thứ tự 10 Hook hash đang cài và trạng thái validated, ledger sau khi cài, cùng mã kết quả của 123 giao dịch riêng biệt trong các hồ sơ này. Release gate toàn bộ vẫn trả BLOCKED cho A01, A04, A06, I06, I07, F01, F06, F07 và R04.

A01: lịch sử registry theo chiều tăng từ SetHook ở ledger 15004073 chỉ có hai Invoke đặt giá và URI ở 15004085 và 15004087 trước giao dịch thiết lập cấu hình đấu giá ở 15004089. Khoảng này không có giao dịch đăng ký thường để làm bằng chứng A01. Việc đặt mask về 0 sau đó đã có ca I03 riêng. Nếu mở lượt nghiệm thu trên registry mới, cần đăng ký thường trước khi thiết lập cấu hình đấu giá lần đầu và thu lại bằng chứng theo cùng registry và lần cài cho toàn bộ báo cáo.
F07 đạt qua đối chiếu lịch sử Testnet của phiên qvfy. Tổng giữ, nợ hoàn và doanh thu (drops) lần lượt là (1,0,0) khi mở, (2,1,0) sau bid mới, (2,0,0) khi chốt và claim, (0,0,2) sau quyết toán. Payment thành công duy nhất từ registry trong khoảng này là hoàn 1 drop cho ví đặt giá đầu, hash 10259AFCF78641549F0B89FE3175D03A2B65B9D292BDC9C9DA24D1ADC650DA99. Báo cáo hiện có 19/27 ca.

A04 và F01 đã đối chiếu qua account_tx của registry và các ví tham gia. Sau khi tắt tại ledger 15018376, qvgc vẫn giữ chỗ, zqx đăng ký và claim được, offer của qvgd được claim, ví nhận hoàn 3 drops. Khi quyết toán qvgd tại ledger 15018389, khoản giữ giảm từ 14 xuống 7, doanh thu tăng từ 4 lên 11 drops. Phần giữ còn lại khớp 2 drops của qvgb và 5 drops của qvgc. Cùng một ví đã nhận đúng từng khoản hoàn 1 drop cho qvfy, 1 cho qvgb và 3 cho qvgc. Báo cáo có 21/27 ca.
R04: zqx.xah đối chiếu tại 9 ledger 15018408–15018443. Offer và cancel giữ nguyên description và primary. Sau Remit và Buy, SDK báo OWNERSHIP_MISMATCH, projection indexer trả recoveryRequired. Sau reconcile hoặc đăng ký lại, hồ sơ trống và primary cũ không còn. Sửa dApp để ẩn hồ sơ cũ khi làm mới cùng tên gặp OWNERSHIP_MISMATCH. Chromium chạy hàm loadProfile với hai phản hồi mismatch đã ghi. Bằng chứng nằm trong r04-pinned-reads.json của ứng viên. Hồ sơ hiện có 22/27 ca.

A06 và F06 đạt trên bản 8780647F. qvhg mở 15 giây trước lúc đóng cửa sổ. Mở mới trước và sau cửa sổ bị từ chối, phiên tồn tại nhận bid rồi chốt. Hạn ban đầu 850888363, trần 850888393. Bid ngoài khoảng gia hạn giữ nguyên hạn, ba bid tiếp theo đưa hạn tới trần. Đo riêng qvhi cho đúng thời điểm hết hạn: bid tại 850888521 bị từ chối, toàn bộ bytes phiên không đổi. Hash 0238D8B5CC78822AF95A4D4C44BB40A66B0AB427ADD126D7C793F6654C8481D5. Cấu hình gốc đã được khôi phục. Lượt thử qvhe trước đó dừng do ví thiếu số dư khả dụng.

A01 chạy độc lập trên registry rMgMH8WvZ1LGtBsdUDpgsFcN391F5d671d với cùng mười hash và namespace. Từ lần cài ở ledger 15019444 tới khi claim aon.xah, cấu hình đấu giá chưa được thiết lập. Đã kiểm tra khóa cấu hình trước khi mua và sau khi nhận tên, kiểm tra chủ NFT. Kết quả này thuộc lần cài riêng. Báo cáo của registry chính có 24/27 ca.
