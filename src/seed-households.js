// Generate MongoDB Extended JSON; this script never connects to a database.
function generateSeed() {
    const households = [];
    const residents = [];
    const surnames = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng'];
    const names = ['An', 'Bình', 'Chi', 'Dũng', 'Giang'];
    const oid = (number) => ({ $oid: number.toString(16).padStart(24, '0') });
    const date = (value) => ({ $date: `${value}T00:00:00.000Z` });

    for (let i = 1; i <= 100; i++) {
        const householdId = oid(0x100000 + i);
        const headName = `${surnames[(i - 1) % 5]} Văn ${names[(i - 1) % 5]} ${i}`;
        households.push({
            _id: householdId,
            soHoKhau: `SEED-HK-${String(i).padStart(3, '0')}`,
            hoTenChuHo: headName,
            diaChi: `Căn hộ mẫu ${String(i).padStart(3, '0')}`,
            khuVuc: 'Khu mẫu',
            ngayLamHoKhau: date('2023-01-01'),
            ghiChu: 'Dữ liệu mẫu'
        });
        for (let j = 0; j < ((i - 1) % 5) + 1; j++) {
            residents.push({
                _id: oid(0x200000 + (i - 1) * 5 + j),
                hoTen: j === 0 ? headName : `${surnames[(i - 1) % 5]} Thành viên ${i}-${j}`,
                ngaySinh: date(j === 0 ? '1980-01-01' : '2000-01-01'),
                gioiTinh: j % 2 === 0 ? 'Nam' : 'Nữ',
                hoKhau: householdId,
                quanHeVoiChuHo: j === 0 ? 'Chủ hộ' : 'Thành viên gia đình',
                ngayDangKyThuongTru: date('2023-01-01')
            });
        }
    }
    return { households, residents };
}

if (require.main === module) {
    const collection = process.argv[2];
    if (!['households', 'residents'].includes(collection) || process.argv.length !== 3) {
        console.error('Usage: node src/seed-households.js households|residents');
        process.exitCode = 1;
    } else {
        process.stdout.write(JSON.stringify(generateSeed()[collection], null, 2) + '\n');
    }
}

module.exports = { generateSeed };
