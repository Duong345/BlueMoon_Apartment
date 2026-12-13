const request = require('supertest');
const mongoose = require('mongoose');

let models;
let app;
let agent;

beforeAll(async () => {
  await mongoose.connect(global.testConfig.mongoServer.getUri());
  models = require('../../src/config');
  jest.spyOn(models, 'connectDatabase').mockReturnValue(new Promise(() => {}));
  app = require('../../src/index');
  agent = request.agent(app);
  await agent.post('/login').type('form').send({ username: 'totruong', password: '123456789' });
});

afterAll(async () => {
  jest.restoreAllMocks();
  await mongoose.disconnect();
});

test('production household form creates exactly one linked head resident', async () => {
  const response = await agent.post('/toquan/hokhau/add').type('form').send({
    soHoKhau: 'HK-PROD', hoTenChuHo: 'Nguyễn Văn A', diaChi: 'A101',
    ngaySinhChuHo: '1980-01-02', gioiTinhChuHo: 'Nam'
  });
  expect(response.status).toBe(302);
  const household = await models.HoKhauCollection.findOne({ soHoKhau: 'HK-PROD' });
  const residents = await models.NhanKhauCollection.find({ hoKhau: household._id });
  expect(residents).toHaveLength(1);
  expect(residents[0]).toMatchObject({ hoTen: 'Nguyễn Văn A', gioiTinh: 'Nam', quanHeVoiChuHo: 'Chủ hộ' });
  expect(residents[0].ngaySinh.toISOString()).toBe('1980-01-02T00:00:00.000Z');
});

test('production API creates a linked head and rejects missing details', async () => {
  const data = { soHoKhau: 'HK-API', hoTenChuHo: 'Trần Thị B', diaChi: 'B101', ngaySinhChuHo: '1990-03-04', gioiTinhChuHo: 'Nữ' };
  const response = await agent.post('/api/toquan/hokhau/create').send(data);
  expect(response.status).toBe(200);
  expect(response.body.success).toBe(true);
  const residents = await models.NhanKhauCollection.find({ hoKhau: response.body.data._id });
  expect(residents).toHaveLength(1);
  expect(residents[0]).toMatchObject({ hoTen: data.hoTenChuHo, gioiTinh: 'Nữ', quanHeVoiChuHo: 'Chủ hộ' });
  const invalid = await agent.post('/api/toquan/hokhau/create').send({ ...data, soHoKhau: 'HK-INVALID', gioiTinhChuHo: '' });
  expect(invalid.status).toBe(400);
  expect(await models.HoKhauCollection.countDocuments({ soHoKhau: 'HK-INVALID' })).toBe(0);
});

test('production route rejects missing head details without creating a household', async () => {
  const response = await agent.post('/toquan/hokhau/add').type('form').send({
    soHoKhau: 'HK-MISSING', hoTenChuHo: 'Test', diaChi: 'A101'
  });
  expect(response.status).toBe(400);
  expect(await models.HoKhauCollection.countDocuments({ soHoKhau: 'HK-MISSING' })).toBe(0);
});
