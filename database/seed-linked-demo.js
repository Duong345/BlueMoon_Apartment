// Tạo dữ liệu minh họa liên kết; chỉ chạy với database rỗng.
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const m = require('../src/config');
const { randomInt } = require('crypto');

const surnames = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Phan', 'Vũ', 'Đặng', 'Bùi', 'Đỗ'];
const maleNames = ['Thanh Tân', 'Minh Đức', 'Quang Huy', 'Tuấn Kiệt', 'Gia Bảo', 'Nhật Minh', 'Hoàng Nam', 'Đức Anh', 'Trung Kiên', 'Thành Đạt'];
const femaleNames = ['Ngọc Anh', 'Thu Hà', 'Mai Phương', 'Thanh Hương', 'Thảo Vy', 'Khánh Linh', 'Bảo Ngọc', 'Hồng Nhung', 'Phương Thảo', 'Diệu Linh'];
const issues = [
    ['maintenance', 'Đèn hành lang nhấp nháy', 'Đèn gần cửa thang máy thường xuyên nhấp nháy vào buổi tối, đề nghị kiểm tra và thay bóng.'],
    ['security', 'Kiểm tra cửa ra vào', 'Cửa ra vào tầng trệt đóng chưa kín, đề nghị kiểm tra khóa và bộ phận tự đóng.'],
    ['facilities', 'Vệ sinh khu sinh hoạt chung', 'Khu vực sinh hoạt chung cần được vệ sinh thêm sau các buổi họp cư dân.'],
    ['neighbor', 'Tiếng ồn vào buổi tối', 'Có tiếng ồn kéo dài sau 22 giờ, mong ban quản lý nhắc nhở các hộ xung quanh.'],
    ['payment', 'Đối chiếu phí gửi xe', 'Đề nghị kiểm tra lại thông tin phí gửi xe trong tháng và phản hồi cho cư dân.']
];
const uri = process.argv[2];
if (!uri) throw new Error('Cần truyền URI database rỗng.');
const date = (year, month, day) => new Date(Date.UTC(year, month - 1, day));

async function main() {
    await mongoose.connect(uri);
    const db = mongoose.connection.db;
    for (const c of await db.listCollections().toArray()) {
        if (await db.collection(c.name).estimatedDocumentCount()) throw new Error('Database không rỗng: từ chối ghi dữ liệu.');
    }
    const password = await bcrypt.hash('BlueMoonDemo2026!', 10);
    const apartments = [], households = [], people = [], users = [], residents = [];
    for (let i = 0; i < 100; i++) {
        const block = i < 50 ? 'A' : 'B';
        const floor = Math.floor((i % 50) / 10) + 1;
        const number = `${block}${floor}${String(i % 10 + 1).padStart(2, '0')}`;
        const apartment = new m.ApartmentCollection({ number, block, floor, type: ['1BHK', '2BHK', '3BHK'][i % 3], area: [55, 75, 92][i % 3], isOccupied: true, status: 'Đã bàn giao', handoverDate: date(2022, 1 + i % 12, 1 + i % 27) });
        const surname = surnames[i % surnames.length];
        const count = randomInt(1, 6);
        const headName = `${surname} ${maleNames[Math.floor(i / 10) % maleNames.length]}`;
        const household = new m.HoKhauCollection({ soHoKhau: `BM-HK-${String(i + 1).padStart(3, '0')}`, hoTenChuHo: headName, diaChi: number, khuVuc: `Tòa ${block}, tầng ${floor}`, ngayLamHoKhau: date(2022 + i % 3, 1 + i % 12, 1 + i % 27), ghiChu: 'Hồ sơ minh họa, không phải thông tin cá nhân thật.' });
        apartments.push(apartment); households.push(household);
        for (let j = 0; j < count; j++) {
            const male = j === 0 || (i + j) % 2 === 0;
            const name = j === 0 ? headName : `${surname} ${(male ? maleNames : femaleNames)[(i + j * 3) % 10]}`;
            const person = new m.NhanKhauCollection({ hoTen: name, ngaySinh: date(j === 0 ? 1970 + i % 25 : j === 1 ? 1975 + i % 23 : 2000 + (i + j) % 18, 1 + (i + j) % 12, 1 + (i * 3 + j) % 27), gioiTinh: male ? 'Nam' : 'Nữ', noiSinh: ['Hà Nội', 'Hải Phòng', 'Nam Định', 'Thái Bình', 'Nghệ An'][i % 5], nguyenQuan: ['Hà Nội', 'Hải Dương', 'Ninh Bình', 'Thanh Hóa'][i % 4], danToc: 'Kinh', ngheNghiep: j < 2 ? ['Kỹ sư', 'Giáo viên', 'Nhân viên văn phòng', 'Kinh doanh', 'Kế toán'][i % 5] : 'Học sinh, sinh viên', cccd: String(100000000000 + i * 10 + j), hoKhau: household._id, quanHeVoiChuHo: ['Chủ hộ', 'Vợ/chồng', 'Con', 'Con', 'Người thân'][j], ngayDangKyThuongTru: household.ngayLamHoKhau });
            people.push(person);
            if (j === 0) {
                const user = new m.UserCollection({ username: `cudan.${String(i + 1).padStart(3, '0')}`, name, password, role: 'cudan', position: 'Cư dân', nhanKhau: person._id });
                const resident = new m.ResidentCollection({ user: user._id, apartment: apartment._id, fullName: name, gender: person.gioiTinh, birthdate: person.ngaySinh, idNumber: person.cccd, phone: `09${String(10000000 + i).padStart(8, '0')}`, email: `cudan${i + 1}@example.test`, moveInDate: household.ngayLamHoKhau });
                users.push(user); residents.push(resident);
            }
        }
    }
    await m.ApartmentCollection.insertMany(apartments);
    await m.HoKhauCollection.insertMany(households);
    await m.NhanKhauCollection.insertMany(people);
    await m.UserCollection.insertMany(users);
    await m.ResidentCollection.insertMany(residents);
    const fees = [];
    const feeNames = ['Phí quản lý chung cư', 'Phí vệ sinh', 'Phí bảo trì thang máy', 'Phí gửi xe máy', 'Phí gửi ô tô', 'Đóng góp cảnh quan', 'Phí an ninh', 'Phí chiếu sáng chung', 'Phí nước sinh hoạt', 'Quỹ sinh hoạt cộng đồng'];
    for (let i = 0; i < 24; i++) fees.push(new m.KhoanThuCollection({ maKhoanThu: `BM-PT-${String(i + 1).padStart(3, '0')}`, tenKhoanThu: `${feeNames[i % 10]} - kỳ ${String(i + 1).padStart(2, '0')}`, soTien: 50000 + (i % 10) * 25000, loaiKhoanThu: i % 10 === 5 || i % 10 === 9 ? 1 : 0, ngayTao: date(2025, 1 + i % 12, 1), hanThanhToan: date(2025, 1 + i % 12, 25), moTa: `Khoản thu minh họa kỳ ${i + 1}, phục vụ quản lý vận hành chung cư.` }));
    await m.KhoanThuCollection.insertMany(fees);
    const payments = [], feedback = [], stays = [], absences = [], changes = [], legacyPayments = [], notices = [], staff = [], requests = [];
    for (let i = 0; i < 100; i++) {
        const resident = residents[i], apartment = apartments[i], user = users[i], household = households[i];
        for (let j = 0; j < 3; j++) {
            const fee = fees[(i + j) % fees.length];
            payments.push({ residentId: resident._id, apartmentId: apartment._id, khoanThu: fee._id, tenNguoiNop: resident.fullName, canHo: apartment.number, soTien: fee.soTien, ngayNop: date(2025, 1 + (i + j) % 12, 10), phuongThucThanhToan: ['cash', 'bank', 'qr'][j], nguoiThu: 'Bộ phận kế toán', trangThai: 'on-time', ghiChu: 'Giao dịch minh họa.' });
        }
        const issue = issues[i % issues.length];
        feedback.push({ residentId: resident._id, apartmentId: apartment._id, resident: resident.fullName, apartment: apartment.number, category: issue[0], title: issue[1], description: issue[2], status: ['pending', 'in-progress', 'resolved', 'rejected'][i % 4], createdAt: date(2025, 1 + i % 12, 1 + i % 27) });
        changes.push({ nhanKhau: user.nhanKhau, hoKhau: household._id, loaiThayDoi: 'Thêm mới', noiDung: `Đăng ký thường trú cho ${resident.fullName} tại căn hộ ${apartment.number}.`, nguoiThucHien: 'Tổ quản lý', ngayThayDoi: household.ngayLamHoKhau });
        if (i < 25) {
            stays.push({ nhanKhau: user.nhanKhau, diaChiTamTru: `Căn hộ ${apartment.number}`, tuNgay: date(2025, 1, 1), denNgay: date(2025, 12, 31), lyDo: 'Làm việc và sinh sống tại khu vực.', trangThai: ['Chờ duyệt', 'Đã duyệt', 'Từ chối'][i % 3] });
            absences.push({ nhanKhau: user.nhanKhau, noiTamTru: ['Hải Phòng', 'Đà Nẵng', 'Hồ Chí Minh', 'Quảng Ninh'][i % 4], tuNgay: date(2025, 4, 1), denNgay: date(2025, 4, 15), lyDo: 'Công tác hoặc thăm gia đình.', trangThai: ['Chờ duyệt', 'Đã duyệt', 'Từ chối'][i % 3] });
            legacyPayments.push({ apartment: apartment._id, resident: resident._id, amount: 200000, type: 'maintenance', status: 'completed', dueDate: date(2025, 5, 25), paidDate: date(2025, 5, 10), paymentMethod: 'cash', notes: 'Thanh toán minh họa.' });
            notices.push({ title: `Thông báo sinh hoạt chung số ${i + 1}`, content: 'Ban quản lý thông báo lịch kiểm tra và bảo dưỡng các thiết bị tại khu vực chung.', postedBy: users[0]._id, postedAt: date(2025, 1 + i % 12, 1 + i % 27) });
            staff.push({ name: `${surnames[i % 10]} ${maleNames[(i + 2) % 10]}`, position: 'Nhân viên kỹ thuật', specialization: ['Điện', 'Nước', 'Thang máy', 'An ninh'][i % 4], phone: `08${String(10000000 + i).padStart(8, '0')}`, email: `kythuat${i + 1}@example.test`, skills: ['Kiểm tra', 'Bảo trì'], notes: 'Nhân sự minh họa.' });
            requests.push({ apartment: apartment._id, requestedBy: user._id, title: issue[1], description: issue[2], priority: ['low', 'medium', 'high'][i % 3], status: ['pending', 'in-progress', 'completed'][i % 3], createdAt: date(2025, 1 + i % 12, 1 + i % 27) });
        }
    }
    await m.NopTienCollection.insertMany(payments);
    await m.FeedbackCollection.insertMany(feedback);
    await m.TamTruCollection.insertMany(stays);
    await m.TamVangCollection.insertMany(absences);
    await m.BienDoiNhanKhauCollection.insertMany(changes);
    await m.PaymentCollection.insertMany(legacyPayments);
    await m.NoticeCollection.insertMany(notices);
    await m.MaintenanceStaffCollection.insertMany(staff);
    await mongoose.model('maintenanceRequests').insertMany(requests);
    console.log(`Đã tạo ${households.length} hộ khẩu, ${people.length} nhân khẩu, ${residents.length} tài khoản cư dân, ${payments.length} giao dịch và ${feedback.length} phản ánh.`);
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => mongoose.disconnect());
