const fs = require('fs');
const mongoose = require('mongoose');
const { EJSON } = require('bson');

async function restore() {
    const uri = process.argv[2];
    if (!uri) throw new Error('Usage: node database/restore.js <MongoDB URI>');
    const backup = EJSON.parse(fs.readFileSync(__dirname + '/bluemoon-current.json', 'utf8'));
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    const db = mongoose.connection.db;
    const existing = await db.listCollections({ type: 'collection' }).toArray();
    for (const collection of existing) {
        if (await db.collection(collection.name).estimatedDocumentCount()) {
            throw new Error(`Database ${db.databaseName} is not empty; no data was imported.`);
        }
    }
    for (const [name, documents] of Object.entries(backup.collections)) {
        if (documents.length) await db.collection(name).insertMany(documents);
        console.log(`${name}: ${documents.length}`);
    }
    console.log(`Restored data into ${db.databaseName}`);
}

restore().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
}).finally(() => mongoose.disconnect());
