import { MongoClient } from 'mongodb';

let databasePromise;
let collectionPromise;
let cameraPromise;

function database() {
  if (!databasePromise) {
    const client = new MongoClient(process.env.MONGODB_URI, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 5000,
    });
    databasePromise = client.connect()
      .then(() => client.db(process.env.MONGODB_DB || 'smart_cane'))
      .catch(async (error) => {
        await client.close().catch(() => {});
        databasePromise = undefined;
        throw error;
      });
  }
  return databasePromise;
}

export function cameraCollection() {
  if (!cameraPromise) {
    cameraPromise = (async () => {
      const collection = (await database()).collection('camera_latest');
      await collection.createIndex({ receivedAt: 1 }, { expireAfterSeconds: 60 });
      return collection;
    })().catch((error) => {
      cameraPromise = undefined;
      throw error;
    });
  }
  return cameraPromise;
}

export function telemetryCollection() {
  if (!collectionPromise) {
    collectionPromise = (async () => {
      const collection = (await database()).collection('telemetry');
      await collection.createIndex({ receivedAt: -1, _id: -1 });
      await collection.createIndex({ receivedAt: 1 }, { expireAfterSeconds: 7 * 86400 });
      return collection;
    })().catch((error) => {
      collectionPromise = undefined;
      throw error;
    });
  }
  return collectionPromise;
}
