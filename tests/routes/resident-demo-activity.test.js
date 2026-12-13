const mongoose = require('mongoose');
const request = require('supertest');
const models = require('../../src/config');
const { UserCollection, ResidentCollection, KhoanThuCollection, NopTienCollection, FeedbackCollection } = models;
const { seedResidentDemo } = require('../../src/seed-resident-demo');

const password = process.env.DEMO_RESIDENT_PASSWORD || 'BlueMoonDemo2026!';
let app;

beforeAll(async () => {
    await global.testConfig.testConnection.asPromise();
    await mongoose.connect(global.testConfig.mongoServer.getUri());
    jest.spyOn(models, 'connectDatabase').mockReturnValue(new Promise(() => {}));
    app = require('../../src/index');
});

beforeEach(async () => {
    await seedResidentDemo();
});

afterAll(async () => {
    jest.restoreAllMocks();
    await mongoose.connection.close();
});

async function logIn(username, api = false) {
    const agent = request.agent(app);
    if (api) {
        await agent.post('/api/login').send({ username, password }).expect(200);
    } else {
        await agent.post('/login').type('form').send({ username, password })
            .expect(302).expect('Location', '/cudan/dashboard');
    }
    return agent;
}

test('the demo residents see the profile and current apartment linked to their own account', async () => {
    await seedResidentDemo();
    expect(await UserCollection.countDocuments({ role: 'cudan' })).toBe(2);
    expect(await ResidentCollection.countDocuments()).toBe(2);

    const an = await logIn('demo.cudan1');
    const binh = await logIn('demo.cudan2', true);
    await request(app).get('/cudan/dashboard').expect(302).expect('Location', '/login');

    const anPage = await an.get('/cudan/thong-tin').expect(200);
    expect(anPage.text).toContain('Nguyễn Minh An');
    expect(anPage.text).toContain('A101');
    expect(anPage.text).not.toContain('Trần Thu Bình');

    const binhProfile = await binh.get('/api/cudan/thong-tin').expect(200);
    expect(binhProfile.body.data.residentInfo).toMatchObject({ name: 'Trần Thu Bình', apartment: 'B204' });

    const emptyDashboard = await an.get('/cudan/dashboard').expect(200);
    expect(emptyDashboard.text).toContain('Căn hộ A101');
    expect(emptyDashboard.text).not.toContain('Phí gửi xe tháng 04/2023');

    const legacy = request.agent(app);
    await legacy.post('/login').type('form').send({ username: 'cudan1', password: '123456789' })
        .expect(302).expect('Location', '/cudan/dashboard');
    await legacy.get('/cudan/thong-tin').expect(200);
});

test('a shared fee has separate status and receipts for the two demo apartments', async () => {
    const an = await logIn('demo.cudan1');
    const binh = await logIn('demo.cudan2', true);
    const fee = await KhoanThuCollection.create({
        maKhoanThu: 'DEMO-ACTIVITY', tenKhoanThu: 'Phí bảo trì demo', soTien: 234567
    });
    const payment = { tenKhoanThu: fee.id, ngayNop: '15/08/2025', paymentMethod: 'cash' };

    const feeForm = await binh.get('/cudan/khoan-thu').expect(200);
    expect(feeForm.text).toContain('value="B204"');
    expect(feeForm.text).toContain('data-amount="234.567 VND"');
    expect(feeForm.text).not.toContain('A0101');

    await an.post('/cudan/khoan-thu/thanh-toan').type('form').send(payment)
        .expect(302).expect('Location', '/cudan/thong-tin');

    const anDashboard = await an.get('/api/cudan/dashboard').expect(200);
    expect(anDashboard.body.data.statistics).toMatchObject({ paidFees: 1, unpaidFees: 0 });
    expect(anDashboard.body.data.recentPayments).toHaveLength(1);

    const binhDashboard = await binh.get('/api/cudan/dashboard').expect(200);
    expect(binhDashboard.body.data.residentInfo.apartment).toBe('B204');
    expect(binhDashboard.body.data.statistics).toMatchObject({ paidFees: 0, unpaidFees: 1 });
    expect(binhDashboard.body.data.recentPayments).toEqual([]);

    const binhFees = await binh.get('/api/cudan/khoan-thu').expect(200);
    expect(binhFees.body.data.khoanThuList.map(item => item._id)).toEqual([fee.id]);

    const attempts = await Promise.all([
        binh.post('/api/cudan/khoan-thu/thanh-toan').send(payment),
        binh.post('/api/cudan/khoan-thu/thanh-toan').send(payment)
    ]);
    expect(attempts.map(response => response.status).sort()).toEqual([200, 400]);

    const linkedPayments = await NopTienCollection.find({ khoanThu: fee._id }).sort({ canHo: 1 });
    expect(linkedPayments.map(item => item.canHo)).toEqual(['A101', 'B204']);
    for (const item of linkedPayments) {
        const resident = await ResidentCollection.findById(item.residentId).populate('apartment', 'number');
        expect(resident.apartment.number).toBe(item.canHo);
        expect(resident.apartment.id).toBe(item.apartmentId.toString());
        expect(item.soTien).toBe(234567);
    }

    await an.post('/cudan/capnhat-thongtin').type('form').send({ name: 'Nguyễn Minh An mới' }).expect(302);
    const anProfile = await an.get('/api/cudan/thong-tin').expect(200);
    expect(anProfile.body.data.payments.map(item => item._id)).toEqual([linkedPayments[0].id]);
    const binhProfile = await binh.get('/api/cudan/thong-tin').expect(200);
    expect(binhProfile.body.data.payments.map(item => item._id)).toEqual([linkedPayments[1].id]);
});

test('feedback keeps its owner after a rename and unlinked history is not attributed by name', async () => {
    const an = await logIn('demo.cudan1');
    const binh = await logIn('demo.cudan2', true);
    const anFeedback = { title: 'Thang máy tầng một', category: 'maintenance', description: 'Kiểm tra cửa thang máy.' };
    const binhFeedback = { title: 'Đèn hành lang tầng hai', category: 'facilities', description: 'Thay đèn hành lang.' };

    await FeedbackCollection.create({
        resident: 'Nguyễn Minh An',
        apartment: 'A101',
        title: 'Bản ghi cũ chưa có liên kết',
        description: 'Giữ bản ghi cho ban quản lý.'
    });
    await an.post('/cudan/feedback/submit').type('form').send(anFeedback).expect(200);
    await binh.post('/api/cudan/feedback/submit').send(binhFeedback).expect(200);
    await an.post('/cudan/capnhat-thongtin').type('form').send({ name: 'Trần Thu Bình' }).expect(302);

    const anPage = await an.get('/cudan/feedback').expect(200);
    expect(anPage.text).toContain(anFeedback.title);
    expect(anPage.text).not.toContain(binhFeedback.title);
    expect(anPage.text).not.toContain('Bản ghi cũ chưa có liên kết');

    const binhList = await binh.get('/api/cudan/feedback').expect(200);
    expect(binhList.body.data.feedbackList.map(item => item.title)).toEqual([binhFeedback.title]);
    expect(await FeedbackCollection.countDocuments({ residentId: { $type: 'objectId' } })).toBe(2);
});
