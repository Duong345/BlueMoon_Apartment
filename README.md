# Blue Moon Apartment

Ứng dụng web quản lý chung cư, xây dựng cho đồ án môn Công nghệ phần mềm. Máy chủ Express kết xuất giao diện EJS và lưu dữ liệu trong MongoDB. Đây là ứng dụng phục vụ học tập/demo, **chưa sẵn sàng triển khai thực tế**.

## Chức năng hiện có

- **Kế toán/quản trị:** xem dashboard, tạo, sửa, xóa khoản thu bắt buộc hoặc tự nguyện; ghi nhận nộp phí và xem thống kê giao dịch. Khoản thu có giao dịch liên quan không thể xóa trực tiếp.
- **Tổ trưởng:** xem và thêm hộ khẩu, nhân khẩu; đăng ký tạm trú/tạm vắng, xem thống kê dân cư và biến động; xem và phản hồi phản ánh của cư dân. Khi thêm hộ khẩu, biểu mẫu yêu cầu ngày sinh và giới tính chủ hộ để tạo nhân khẩu chủ hộ.
- **Tổ phó:** dashboard và thống kê dân cư.
- **Cư dân:** xem khoản thu, ghi nhận thanh toán, xem/cập nhật thông tin cá nhân và gửi phản ánh.
- Một số chức năng có API JSON bên cạnh giao diện web. Các phương thức thanh toán trong ứng dụng là thông tin ghi nhận, không nên hiểu là đã tích hợp cổng thanh toán thực.

Một số trang hoặc số liệu còn mang tính minh họa; không phải toàn bộ route đều hoàn thiện. Xem phần lưu ý bên dưới trước khi sử dụng.

## Công nghệ và cấu trúc

- Node.js, Express, EJS và `express-session`; Mongoose và MongoDB.
- JWT cho một số API; PDFKit và Puppeteer có trong phụ thuộc dự án.
- Jest, Supertest và `mongodb-memory-server` cho kiểm thử; Nodemon cho phát triển.
- `src/index.js`: ứng dụng, middleware và các route; `src/config.js`: kết nối MongoDB, model và khởi tạo dữ liệu mẫu.
- `views/`: giao diện EJS; `public/`: tài nguyên tĩnh; `tests/`: kiểm thử; các thư mục đánh số chứa tài liệu đồ án.

## Yêu cầu

- Git, Node.js >= 16 và npm >= 8 theo `package.json`. Kiểm tra bằng `node --version` và `npm --version`.
- MongoDB Server đang chạy và có thể kết nối; ví dụ dưới đây dùng MongoDB cục bộ tại cổng 27017. `mongosh` hữu ích để kiểm tra nhưng không bắt buộc cho ứng dụng.
- Kết nối mạng khi cài phụ thuộc; Puppeteer và MongoDB Memory Server có thể cần tải binary tương thích với hệ điều hành. Trên Linux, các binary này có thể cần thư viện hệ thống bổ sung.

## Cài đặt và chạy cục bộ

Chạy các lệnh từ thư mục gốc repository. Trên Windows có thể dùng PowerShell; trên macOS/Linux dùng Terminal. Các lệnh `git` và `npm` bên dưới dùng được trên cả ba hệ điều hành.

### 1. Lấy mã nguồn và cài phụ thuộc

```sh
git clone <URL-repository>
cd BlueMoon_Apartment
npm ci
```

Thay `<URL-repository>` bằng địa chỉ repository thực tế. `npm ci` sử dụng lockfile và thay thế thư mục `node_modules` hiện có.

### 2. Khởi động MongoDB

Cài MongoDB Community Server theo hướng dẫn chính thức phù hợp với hệ điều hành. Đảm bảo dịch vụ `mongod` đang chạy trước khi khởi động ứng dụng:

- **Windows:** khởi động dịch vụ MongoDB trong Services nếu đã cài dưới dạng dịch vụ, hoặc chạy `mongod` theo cấu hình cài đặt của bạn.
- **macOS:** khởi động dịch vụ MongoDB theo cách đã cài, chẳng hạn qua Homebrew Services nếu dùng Homebrew.
- **Linux:** khởi động dịch vụ `mongod` bằng trình quản lý dịch vụ của bản phân phối, chẳng hạn `sudo systemctl start mongod` nếu dịch vụ có tên đó.

Nếu có `mongosh`, kiểm tra kết nối cục bộ bằng `mongosh "mongodb://127.0.0.1:27017"`. Database `BlueMoonApartment` được MongoDB tạo khi ứng dụng ghi dữ liệu; không cần tạo thủ công trước.

### 3. Cấu hình môi trường

Ứng dụng nạp `.env` tại thư mục gốc qua `dotenv`. Có thể bỏ qua file này để dùng giá trị mặc định, hoặc tạo `.env` với nội dung ví dụ:

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/BlueMoonApartment
PORT=5000
```

`MONGODB_URI` chọn server và database; `PORT` chọn cổng HTTP. Với MongoDB có xác thực hoặc chạy ở nơi khác, dùng URI tương ứng và không chia sẻ thông tin xác thực. `.gitignore` hiện **không bỏ qua `.env`**: không commit file chứa thông tin nhạy cảm. Các khóa session/JWT hiện được đặt trong mã nguồn, không được cấu hình bởi các biến trên.

### 4. Chạy ứng dụng

```sh
npm start
```

Hoặc chạy chế độ phát triển tự khởi động lại khi mã thay đổi:

```sh
npm run dev
```

Sau khi thấy thông báo kết nối database và máy chủ đang chạy, mở <http://localhost:5000> rồi vào `/login`. Nhấn `Ctrl+C` để dừng. Khi không kết nối được MongoDB, ứng dụng báo lỗi và không mở cổng; kiểm tra dịch vụ, URI và quyền truy cập. Nếu cổng 5000 đã được sử dụng, đổi `PORT` trong `.env` rồi khởi động lại.

## Tài khoản demo

Đăng nhập tại `/login` bằng một trong các tên người dùng sau; mật khẩu demo chung là `123456789`.

| Tên đăng nhập | Vai trò giao diện |
| --- | --- |
| `ketoan` | Kế toán/quản trị |
| `totruong` | Tổ trưởng |
| `topho` | Tổ phó |
| `cudan1` | Cư dân |

Các tài khoản trong bảng trên là tài khoản demo của bản mẫu.

Để tạo hai tài khoản cư dân liên kết với căn hộ trên database phát triển đang chạy, dùng
`npm run seed:resident-demo`. Lệnh dùng `MONGODB_URI` của ứng dụng và giữ hồ sơ đã lưu khi chạy lại.

| Tên đăng nhập | Hồ sơ | Căn hộ |
| --- | --- | --- |
| `demo.cudan1` | Nguyễn Minh An | A101 |
| `demo.cudan2` | Trần Thu Bình | B204 |

Hai tài khoản liên kết dùng mật khẩu demo `BlueMoonDemo2026!`, hoặc giá trị
`DEMO_RESIDENT_PASSWORD` nếu đã đặt trước lần seed đầu tiên. Giao diện đăng nhập và
`POST /api/login` đều hỗ trợ hai tài khoản này.

Dashboard, lịch sử nộp phí và phản ánh của tài khoản liên kết dùng ID cư dân và căn hộ.
Các bản ghi cũ thiếu hai ID vẫn được lưu trong database và hiển thị ở màn hình nghiệp vụ của ban quản lý.

## Dữ liệu mẫu và seed

Khi kết nối database, `src/config.js` tự kiểm tra và tạo một số tài khoản, căn hộ, hồ sơ cư dân, yêu cầu bảo trì và khoản thu mẫu nếu các collection tương ứng chưa có dữ liệu. Một phần dữ liệu được tạo ngẫu nhiên; dữ liệu nộp tiền mẫu có điều kiện khởi tạo riêng, nên không mặc định mọi collection đều có dữ liệu ngay lần chạy đầu. Việc này ghi vào database trong `MONGODB_URI`; chỉ dùng database phát triển riêng.

File `database/bluemoon-current.json` là bản xuất các document từ database dự án tại thời điểm tạo file, bao gồm 100 hộ khẩu và 311 nhân khẩu cùng các collection khác. File có thể chứa dữ liệu và mật khẩu demo: chỉ chia sẻ khi nội dung phù hợp; không dùng dữ liệu cá nhân thật. Bản xuất lưu document và kiểu dữ liệu BSON, không sao lưu index hay cấu hình database.

Sau khi cài dependencies và khởi động MongoDB, khôi phục vào **database mới, chưa có document**, trước khi chạy `npm start`:

```sh
node database/restore.js "mongodb://127.0.0.1:27017/BlueMoonApartment"
```

Đổi URI nếu cần; script từ chối nhập khi database đích đã có document và không xóa dữ liệu. Quá trình nhập không có transaction: nếu bị gián đoạn hoặc lỗi, database có thể nhập dở; kiểm tra và xử lý database đích trước khi thử lại. Khi ứng dụng khởi động, Mongoose sẽ tạo index theo schema, và việc tự khởi tạo dữ liệu mẫu nêu trên có thể bổ sung document vào các collection còn trống.

Ngoài ra, `hokhaus.json` và `nhankhaus.json` là bộ dữ liệu mẫu riêng được tạo lại nhất quán: 100 hộ và 300 nhân khẩu, không phải bản xuất database hiện tại.

Để nhập dữ liệu, cài thêm [MongoDB Database Tools](https://www.mongodb.com/docs/database-tools/installation/installation/), đảm bảo lệnh `mongoimport` có trong PATH và MongoDB đang chạy. Từ thư mục gốc dự án, chạy các lệnh sau **trước khi tạo hộ khẩu hoặc nhân khẩu khác**, với database phát triển mới:

```sh
mongoimport --uri "mongodb://127.0.0.1:27017/BlueMoonApartment" --collection hokhaus --jsonArray --file database/hokhaus.json
mongoimport --uri "mongodb://127.0.0.1:27017/BlueMoonApartment" --collection nhankhaus --jsonArray --file database/nhankhaus.json
```

Nếu dùng `MONGODB_URI` khác, thay URI trong cả hai lệnh cho khớp. Nhập cả hai collection để liên kết hộ khẩu và nhân khẩu đầy đủ. Lệnh không xóa dữ liệu, nhưng không nên chạy lại hoặc nhập vào database có sẵn: ID và số hộ khẩu cố định có thể trùng, gây lỗi và nhập dở dang. Không dùng `--drop` với database quan trọng.

Các file chỉ chứa hộ khẩu và nhân khẩu, không chứa khoản thu hay dữ liệu khác. Có thể tái tạo file mẫu bằng `node src/seed-households.js households` và `node src/seed-households.js residents`; script này chỉ in JSON, không kết nối database.

## Kiểm thử

```sh
npm run test:setup
npm test
```

`test:setup` thử khởi động MongoDB Memory Server và kết nối; nó không khởi tạo database của ứng dụng. Bộ Jest dùng MongoDB tạm qua `mongodb-memory-server`, có thể tải binary MongoDB khi chạy lần đầu. Cần môi trường hỗ trợ binary đó và kết nối mạng nếu chưa có bản tải trong cache.

Các lệnh khác:

```sh
npm run test:watch
npm run test:coverage
npm run test:auth
npm run test:ho-khau
npm run test:khoan-thu
npm run test:nop-phi
npm run test:feedback
npm run test:profile
npm run test:stats
npm run test:utils
```

Báo cáo coverage được ghi vào `coverage/`. Không giả định mọi kiểm thử đều là kiểm thử tích hợp đầy đủ: đọc từng file trong `tests/` để biết phạm vi và dữ liệu sử dụng.

## Lưu ý và giới hạn

- Thông tin đăng nhập demo, khóa JWT và session được hard-code; session dùng cấu hình mặc định trong bộ nhớ và cookie không bật `secure`. Không đưa ứng dụng ra Internet hoặc dùng dữ liệu cá nhân thật khi chưa sửa xác thực, phân quyền và cấu hình bảo mật.
- Khởi động có thể tự ghi dữ liệu mẫu vào database. Một số route xóa/reset dữ liệu; tránh dùng database có dữ liệu quan trọng. Sao lưu trước khi thử nghiệm.
- Một số thống kê dashboard có giá trị dự phòng hoặc placeholder, không phải báo cáo nghiệp vụ đáng tin cậy. Một số route tham chiếu template không có trong `views/`, nên có thể trả lỗi khi truy cập; cần kiểm tra mã nguồn trước khi dựa vào chức năng đó.
- Dự án có nhiều route trùng nhau trong `src/index.js`; thứ tự đăng ký route Express ảnh hưởng handler được thực thi. Việc import file này cũng khởi động kết nối database và server, cần lưu ý khi viết test.
