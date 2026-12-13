const { generateSeed } = require('../src/seed-households');
const { HoKhauCollection, NhanKhauCollection } = require('../src/config');

test('generates deterministic, valid households with exactly one matching head', () => {
    const seed = generateSeed();
    expect(seed).toEqual(generateSeed());
    expect(seed.households).toHaveLength(100);
    expect(seed.residents).toHaveLength(300);
    expect(new Set(seed.households.map(h => h.soHoKhau)).size).toBe(100);
    expect(new Set(seed.residents.map(r => r._id.$oid)).size).toBe(300);
    for (const household of seed.households) {
        const members = seed.residents.filter(r => r.hoKhau.$oid === household._id.$oid);
        expect(members.length).toBeGreaterThanOrEqual(1);
        expect(members.length).toBeLessThanOrEqual(5);
        const heads = members.filter(r => r.quanHeVoiChuHo === 'Chủ hộ');
        expect(heads).toHaveLength(1);
        expect(heads[0].hoTen).toBe(household.hoTenChuHo);
        expect(new HoKhauCollection({ ...household, _id: household._id.$oid, ngayLamHoKhau: household.ngayLamHoKhau.$date }).validateSync()).toBeUndefined();
        for (const member of members) {
            expect(new NhanKhauCollection({ ...member, _id: member._id.$oid, hoKhau: member.hoKhau.$oid, ngaySinh: member.ngaySinh.$date, ngayDangKyThuongTru: member.ngayDangKyThuongTru.$date }).validateSync()).toBeUndefined();
        }
    }
});
