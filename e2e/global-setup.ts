import postgres from 'postgres';
import { adminUrl, databaseName } from './database';

/** Gives every run an empty database. The app under test starts after this and migrates it. */
export default async function globalSetup() {
	const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
	try {
		await admin`drop database if exists ${admin(databaseName)} with (force)`;
		await admin`create database ${admin(databaseName)}`;
	} finally {
		await admin.end();
	}
}
