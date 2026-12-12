// A listener contact whose number is on the DJ roster carries the DJ's
// first and last name (migration 008). The roster always wins.
const h = require('./helpers');
const { test, before, after, beforeEach, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

let staff;

before(async () => {
  await h.resetDb();
  await h.startApp();
  staff = h.client();
  await staff.login('staff');
});
after(h.stopApp);
beforeEach(async () => {
  await h.pool.query('TRUNCATE dj_roster, dj_inbound_messages, dj_outbound_replies, dj_slack_threads, contacts, messages RESTART IDENTITY CASCADE');
  h.twilioService.dryRun.reset();
});

const contact = async (phone) =>
  (await h.pool.query('SELECT first_name, last_name FROM contacts WHERE phone_number = $1', [phone])).rows[0];
const names = (c) => c && [c.first_name, c.last_name];
const listenerText = (from, body) => h.twilioPost('/webhook/sms', { From: from, Body: body, To: h.LISTENER_NUMBER });

describe('DJ roster name -> listener contact', () => {
  test('adding a DJ on /admin/djs replaces the listener name', async () => {
    await h.addListener(h.fake(301), { first_name: 'Mac' });
    const res = await staff.post('/admin/djs', { json: { phone: '901-555-0301', firstName: 'Arthur', lastName: 'McLemore', showName: 'Night' } });
    assert.equal(res.status, 200);
    assert.deepEqual(names(await contact(h.fake(301))), ['Arthur', 'McLemore']);
  });

  test('editing a DJ name updates the contact; moving the DJ to a new number names that contact too', async () => {
    await h.addListener(h.fake(302));
    await h.addListener(h.fake(303));
    const dj = await h.addDj({ phone_number: h.fake(302), first_name: 'Ana', last_name: 'Lee' });
    assert.deepEqual(names(await contact(h.fake(302))), ['Ana', 'Lee']);

    let res = await staff.patch(`/admin/djs/${dj.id}`, { json: { phone: '901-555-0302', firstName: 'Ana', lastName: 'Lee-Park', showName: 'Night' } });
    assert.equal(res.status, 200);
    assert.deepEqual(names(await contact(h.fake(302))), ['Ana', 'Lee-Park']);

    res = await staff.patch(`/admin/djs/${dj.id}`, { json: { phone: '901-555-0303', firstName: 'Ana', lastName: 'Lee-Park', showName: 'Night' } });
    assert.equal(res.status, 200);
    assert.deepEqual(names(await contact(h.fake(303))), ['Ana', 'Lee-Park']);
  });

  test('a name the DJ texts after signing up reaches the contact', async () => {
    await h.addListener(h.fake(304), { first_name: 'R' });
    const dj = await h.addDj({ phone_number: h.fake(304), first_name: null, last_name: null, name_requested_at: new Date(), name_request_count: 1 });
    assert.deepEqual(names(await contact(h.fake(304))), ['R', null], 'no roster name yet: contact untouched');
    await h.djText(dj.phone_number, 'Robin Q. Public');
    assert.deepEqual(names(await contact(h.fake(304))), ['Robin', 'Q. Public']);
  });

  test('a DJ texting the listener line for the first time creates a contact with the DJ name', async () => {
    await h.addDj({ phone_number: h.fake(305), first_name: 'Jenny', last_name: 'Example' });
    await listenerText(h.fake(305), 'Love this song');
    assert.deepEqual(names(await contact(h.fake(305))), ['Jenny', 'Example']);
  });

  test('the contact name editor cannot change a DJ name, but still works for other listeners', async () => {
    await h.addListener(h.fake(306));
    await h.addDj({ phone_number: h.fake(306), first_name: 'Liv', last_name: 'Example' });
    let res = await staff.patch('/admin/contacts/' + encodeURIComponent(h.fake(306)), { json: { first_name: 'Liv' } });
    assert.equal(res.status, 200);
    assert.deepEqual(names(await contact(h.fake(306))), ['Liv', 'Example']);

    await h.addListener(h.fake(307), { first_name: 'Old', last_name: 'Name' });
    res = await staff.patch('/admin/contacts/' + encodeURIComponent(h.fake(307)), { json: { first_name: 'Pat Smith' } });
    assert.equal(res.status, 200);
    assert.deepEqual(names(await contact(h.fake(307))), ['Pat Smith', null]);
  });

  test('a DJ with no listener contact never gets one', async () => {
    await staff.post('/admin/djs', { json: { phone: '901-555-0308', firstName: 'No', lastName: 'Contact', showName: 'Night' } });
    assert.equal(await contact(h.fake(308)), undefined);
    assert.equal(await h.count('SELECT count(*) FROM contacts'), 0);
  });

  test('a DJ with no name leaves the contact name alone', async () => {
    await h.addListener(h.fake(309), { first_name: 'Sam' });
    await h.addDj({ phone_number: h.fake(309), first_name: null, last_name: null });
    assert.deepEqual(names(await contact(h.fake(309))), ['Sam', null]);
  });

  test('the migration backfills existing contacts and can run again', async () => {
    // Simulate contacts named before the triggers existed.
    await h.pool.query('ALTER TABLE contacts DISABLE TRIGGER contacts_take_dj_name');
    await h.pool.query('ALTER TABLE dj_roster DISABLE TRIGGER dj_roster_push_name_to_contact');
    try {
      await h.addListener(h.fake(310), { first_name: 'Jared' });
      await h.addListener(h.fake(311));
      await h.addDj({ phone_number: h.fake(310), first_name: 'Jay B.', last_name: 'Boyd' });
      await h.addDj({ phone_number: h.fake(311), first_name: 'Dee', last_name: 'Example' });
    } finally {
      await h.pool.query('ALTER TABLE contacts ENABLE TRIGGER contacts_take_dj_name');
      await h.pool.query('ALTER TABLE dj_roster ENABLE TRIGGER dj_roster_push_name_to_contact');
    }
    const sql = fs.readFileSync(path.join(__dirname, '../db/migrations/008_contacts_name_from_dj_roster.sql'), 'utf8');
    await h.pool.query(sql);
    await h.pool.query(sql);
    assert.deepEqual(names(await contact(h.fake(310))), ['Jay B.', 'Boyd']);
    assert.deepEqual(names(await contact(h.fake(311))), ['Dee', 'Example']);
  });

  test('admin pages and the dashboard API show the full name', async () => {
    await h.addDj({ phone_number: h.fake(312), first_name: 'Arthur', last_name: 'McLemore' });
    await listenerText(h.fake(312), 'Hello');
    let res = await staff.get('/admin/contacts');
    assert.match(res.text, /Arthur McLemore/);
    assert.match(res.text, /DJ roster<\/span>/);
    res = await staff.get('/admin/messages');
    assert.match(res.text, /<div class="contact-name">Arthur McLemore<\/div>/);
    res = await staff.get('/api/messages');
    assert.equal(res.status, 200);
    const msg = res.data.find((m) => m.phone === h.fake(312));
    assert.deepEqual([msg.first_name, msg.last_name], ['Arthur', 'McLemore']);
  });
});
