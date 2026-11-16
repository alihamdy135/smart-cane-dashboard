import { MongoClient } from 'mongodb';

let collectionPromise;

export function telemetryCollection() {
  if (!collectionPromise) {
    const client = new MongoClient(process.env.MONGODB_URI, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 5000,
    });
    collectionPromise = (async () => {
      await client.connect();
      const collection = client.db(process.env.MONGODB_DB || 'smart_cane').collection('telemetry');
      await collection.createIndex({ receivedAt: -1, _id: -1 });
      await collection.createIndex({ receivedAt: 1 }, { expireAfterSeconds: 7 * 86400 });
      return collection;
    })().catch(async (error) => {
      await client.close().catch(() => {});
      collectionPromise = undefined;
      throw error;
    });
  }
  return collectionPromise;
}
