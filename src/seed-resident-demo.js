require('dotenv').config();
const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const { connectDatabase, ApartmentCollection, UserCollection, ResidentCollection } = require('./config');

const demoResidents = [
    {
        username: 'demo.cudan1',
        apartment: { number: 'A101', floor: 1, block: 'A', type: '2BHK', area: 75 },
        profile: {
            fullName: 'Nguyễn Minh An',
            email: 'minh.an@example.test',
            phone: '0900000101',
            birthdate: new Date('1994-03-12'),
            moveInDate: new Date('2023-01-15')
        }
    },
    {
        username: 'demo.cudan2',
        apartment: { number: 'B204', floor: 2, block: 'B', type: '2BHK', area: 75 },
        profile: {
            fullName: 'Trần Thu Bình',
            email: 'thu.binh@example.test',
            phone: '0900000204',
            birthdate: new Date('1996-10-24'),
            moveInDate: new Date('2024-02-20')
        }
    }
];

async function seedResidentDemo() {
    const password = await bcrypt.hash(process.env.DEMO_RESIDENT_PASSWORD || 'BlueMoonDemo2026!', 10);
    await Promise.all([ApartmentCollection.init(), UserCollection.init(), ResidentCollection.init()]);

    for (const { username, apartment, profile } of demoResidents) {
        const unit = await ApartmentCollection.findOneAndUpdate(
            { number: apartment.number },
            { $setOnInsert: { ...apartment, status: 'Đã bàn giao', isOccupied: true } },
            { new: true, upsert: true }
        );
        const user = await UserCollection.findOneAndUpdate(
            { username },
            { $setOnInsert: { name: profile.fullName, password, role: 'cudan', position: 'Cư dân' } },
            { new: true, upsert: true }
        );

        if (user.role !== 'cudan') throw new Error('Tên tài khoản không thuộc vai trò cư dân: ' + username);

        await ResidentCollection.updateOne(
            { user: user._id },
            { $setOnInsert: { ...profile, apartment: unit._id } },
            { upsert: true }
        );
    }
}

async function main() {
    try {
        await connectDatabase({ initialize: false });
        await seedResidentDemo();
        console.log('Tài khoản cư dân demo đã có trong cơ sở dữ liệu.');
    } finally {
        await mongoose.disconnect();
    }
}

if (require.main === module) {
    main().catch(error => {
        console.error('Không thể tạo tài khoản cư dân demo:', error.message);
        process.exitCode = 1;
    });
}

module.exports = { seedResidentDemo };
