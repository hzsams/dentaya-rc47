import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

type Row<T extends Record<string, unknown>> = T;

const ids = {
  clinicUser: "00000000-0000-4000-8000-000000000101",
  labUser: "00000000-0000-4000-8000-000000000102",
  courierUser: "00000000-0000-4000-8000-000000000103",
  courierManager: "00000000-0000-4000-8000-000000000104",
  otherCourier: "00000000-0000-4000-8000-000000000105",
  clinicOrg: "00000000-0000-4000-8000-000000000201",
  labOrg: "00000000-0000-4000-8000-000000000202",
  courierOrg: "00000000-0000-4000-8000-000000000203",
  patient: "00000000-0000-4000-8000-000000000301",
  caseId: "00000000-0000-4000-8000-000000000401",
  project: "00000000-0000-4000-8000-000000000501",
  design1: "00000000-0000-4000-8000-000000000601",
  design2: "00000000-0000-4000-8000-000000000602",
  driver: "00000000-0000-4000-8000-000000000701",
  otherDriver: "00000000-0000-4000-8000-000000000702",
  shipmentRequest1: "00000000-0000-4000-8000-000000000801",
  shipmentRequest2: "00000000-0000-4000-8000-000000000802",
};

const database = new PGlite({ extensions: { pgcrypto } });

await database.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  create schema extensions;
  create schema auth;
  create function auth.uid()
  returns uuid
  language sql
  stable
  as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;

  create table auth.users (
    id uuid primary key,
    email text,
    email_confirmed_at timestamptz,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );

  create schema storage;
  create table storage.buckets (
    id text primary key,
    name text not null unique,
    public boolean not null default false,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key,
    bucket_id text not null references storage.buckets(id),
    name text not null,
    owner_id uuid
  );
  alter table storage.objects enable row level security;
  grant usage on schema auth, storage to authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;
`);

const migrationsDirectory = path.join(process.cwd(), "supabase", "migrations");
const migrationFiles = (await readdir(migrationsDirectory))
  .filter((file) => file.endsWith(".sql"))
  .sort();

for (const file of migrationFiles) {
  const sql = await readFile(path.join(migrationsDirectory, file), "utf8");
  try {
    await database.exec(sql);
  } catch (error) {
    throw new Error(`Migration failed before E2E workflow test: ${file}`, { cause: error });
  }
}

async function asUser(userId: string) {
  await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId]);
}

async function expectFailure(label: string, action: () => Promise<unknown>, pattern?: RegExp) {
  let error: unknown = null;
  try {
    await action();
  } catch (caught) {
    error = caught;
  }

  assert.ok(error, `${label}: expected the database to reject the operation.`);
  if (pattern) {
    const message = error instanceof Error ? error.message : String(error);
    assert.match(message, pattern, `${label}: rejection did not match the expected guard.`);
  }
}

async function caseStatus() {
  const result = await database.query<Row<{ status: string }>>(
    `select status from public.cases where id = $1`,
    [ids.caseId],
  );
  return result.rows[0]?.status;
}

await database.exec(`
  insert into auth.users(id, email) values
    ('${ids.clinicUser}', 'clinic@dentaya.test'),
    ('${ids.labUser}', 'lab@dentaya.test'),
    ('${ids.courierUser}', 'courier@dentaya.test'),
    ('${ids.courierManager}', 'dispatch@dentaya.test'),
    ('${ids.otherCourier}', 'other-driver@dentaya.test');

  insert into public.profiles(id, full_name, email) values
    ('${ids.clinicUser}', 'DentAYA Klinik', 'clinic@dentaya.test'),
    ('${ids.labUser}', 'DentAYA Lab', 'lab@dentaya.test'),
    ('${ids.courierUser}', 'DentAYA Kurye', 'courier@dentaya.test')
  on conflict (id) do update set full_name = excluded.full_name, email = excluded.email;

  insert into public.organizations(
    id, name, slug, org_type, directory_visible, created_by,
    address_line1, address_district, address_city, address_country_code,
    address_formatted, address_lat, address_lng, address_place_id, address_verified_at
  ) values
    (
      '${ids.clinicOrg}', 'DentAYA Pilot Klinik', 'dentaya-pilot-klinik', 'clinic', false, '${ids.clinicUser}',
      'Bağdat Caddesi No: 100', 'Kadıköy', 'İstanbul', 'TR',
      'Bağdat Caddesi No: 100, Kadıköy, İstanbul, Türkiye', 40.970900, 29.064800, 'clinic-place', now()
    ),
    (
      '${ids.labOrg}', 'DentAYA Pilot Lab', 'dentaya-pilot-lab', 'laboratory', true, '${ids.labUser}',
      'Atatürk Caddesi No: 25', 'Konak', 'İzmir', 'TR',
      'Atatürk Caddesi No: 25, Konak, İzmir, Türkiye', 38.423700, 27.142800, 'lab-place', now()
    ),
    ('${ids.courierOrg}', 'DentAYA Pilot Kurye', 'dentaya-pilot-kurye', 'courier', true, '${ids.courierUser}', null, null, null, 'TR', null, null, null, null, null);

  insert into public.memberships(organization_id, user_id, role, status) values
    ('${ids.clinicOrg}', '${ids.clinicUser}', 'dentist', 'active'),
    ('${ids.labOrg}', '${ids.labUser}', 'technician', 'active'),
    ('${ids.courierOrg}', '${ids.courierUser}', 'courier', 'active'),
    ('${ids.courierOrg}', '${ids.courierManager}', 'admin', 'active'),
    ('${ids.courierOrg}', '${ids.otherCourier}', 'courier', 'active');

  insert into public.patients(id, owning_org_id, first_name, last_name, consent_status, created_by) values
    ('${ids.patient}', '${ids.clinicOrg}', 'Pilot', 'Hasta', 'granted', '${ids.clinicUser}');

  insert into public.cases(
    id, case_number, patient_id, clinic_org_id, lab_org_id, patient_reference,
    title, case_type, status, tooth_codes, created_by, updated_by
  ) values (
    '${ids.caseId}', 'DYA-RC11-001', '${ids.patient}', '${ids.clinicOrg}', '${ids.labOrg}',
    'Pilot Hasta', 'RC11 Uçtan Uca Pilot Ops Test', 'crown', 'new', array['11'],
    '${ids.clinicUser}', '${ids.clinicUser}'
  );

  insert into public.courier_drivers(
    id, organization_id, user_id, full_name, vehicle_type, plate, status
  ) values (
    '${ids.driver}', '${ids.courierOrg}', '${ids.courierUser}', 'Pilot Sürücü',
    'motorcycle', '35 DYA 006', 'available'
  ), (
    '${ids.otherDriver}', '${ids.courierOrg}', '${ids.otherCourier}', 'İkinci Sürücü',
    'car', '35 DYA 007', 'available'
  );
`);

await asUser(ids.clinicUser);
await expectFailure(
  "clinic cannot accept a laboratory case",
  () => database.query(`select public.dentaya_transition_case($1, 'accepted')`, [ids.caseId]),
  /Only the assigned laboratory can accept/i,
);

await asUser(ids.labUser);
await database.query(`select public.dentaya_transition_case($1, 'accepted')`, [ids.caseId]);
assert.equal(await caseStatus(), "accepted", "Lab acceptance must move the case to accepted.");

await expectFailure(
  "illegal accepted → qc transition",
  () => database.query(`update public.cases set status = 'qc' where id = $1`, [ids.caseId]),
  /Invalid DentAYA case transition/i,
);

await database.exec(`
  insert into public.attachments(
    id, patient_id, case_id, storage_bucket, storage_path, file_name, category, created_by
  ) values (
    '${ids.design1}', '${ids.patient}', '${ids.caseId}', 'dentaya-files',
    'cases/${ids.caseId}/design-v1.stl', 'design-v1.stl', 'design', '${ids.labUser}'
  );

  insert into public.design_projects(
    id, case_id, lab_org_id, title, restoration_type, tooth_codes, status, workflow_stage,
    created_by, updated_by
  ) values (
    '${ids.project}', '${ids.caseId}', '${ids.labOrg}', 'Pilot Crown', 'crown', array['11'],
    'working', 'design', '${ids.labUser}', '${ids.labUser}'
  );
`);

const v1 = await database.query<Row<{ id: string }>>(
  `select public.dentaya_submit_design_version($1, $2, null, 1, '{}'::jsonb, 'RC8 v1') as id`,
  [ids.project, ids.design1],
);
assert.ok(v1.rows[0]?.id, "Design v1 must be submitted transactionally.");
assert.equal(await caseStatus(), "approval", "Submitting v1 must move the case to approval.");

const review1Result = await database.query<Row<{ id: string }>>(
  `select id from public.case_design_reviews where case_id = $1 and version_number = 1`,
  [ids.caseId],
);
const review1 = review1Result.rows[0]?.id;
assert.ok(review1, "Design v1 must create exactly one review row.");

await asUser(ids.clinicUser);
await database.query(
  `select public.dentaya_review_design($1, 'revision_requested', 'Kontakt bölgesini düzelt.')`,
  [review1],
);
assert.equal(await caseStatus(), "design", "A revision request must return the case to design.");

await expectFailure(
  "second decision on the same design review",
  () => database.query(`select public.dentaya_review_design($1, 'approved', null)`, [review1]),
  /already been decided|final/i,
);

await asUser(ids.labUser);
await database.exec(`
  insert into public.attachments(
    id, patient_id, case_id, storage_bucket, storage_path, file_name, category, created_by
  ) values (
    '${ids.design2}', '${ids.patient}', '${ids.caseId}', 'dentaya-files',
    'cases/${ids.caseId}/design-v2.stl', 'design-v2.stl', 'design', '${ids.labUser}'
  );
`);

const v2 = await database.query<Row<{ id: string }>>(
  `select public.dentaya_submit_design_version($1, $2, null, 2, '{}'::jsonb, 'RC8 v2') as id`,
  [ids.project, ids.design2],
);
assert.ok(v2.rows[0]?.id, "Design v2 must be submitted after revision.");
assert.equal(await caseStatus(), "approval", "Submitting v2 must move the case back to approval.");

await expectFailure(
  "stale concurrent design version",
  () => database.query(
    `select public.dentaya_submit_design_version($1, $2, null, 2, '{}'::jsonb, 'stale')`,
    [ids.project, ids.design2],
  ),
  /review is already pending|version changed concurrently|Case is not ready for a design submission/i,
);

const review2Result = await database.query<Row<{ id: string }>>(
  `select id from public.case_design_reviews where case_id = $1 and version_number = 2`,
  [ids.caseId],
);
const review2 = review2Result.rows[0]?.id;
assert.ok(review2, "Design v2 must create a second review row.");

await asUser(ids.clinicUser);
await database.query(`select public.dentaya_review_design($1, 'approved', null)`, [review2]);
assert.equal(await caseStatus(), "production", "Approval must move the case to production.");

await asUser(ids.labUser);
await database.query(`select public.dentaya_transition_case($1, 'qc')`, [ids.caseId]);
await database.query(`select public.dentaya_transition_case($1, 'ready')`, [ids.caseId]);
assert.equal(await caseStatus(), "ready", "Lab must be able to move production → qc → ready atomically.");

await asUser(ids.clinicUser);
const shipment1 = await database.query<Row<{ id: string }>>(
  `select public.dentaya_create_case_shipment($1, null, $2) as id`,
  [ids.caseId, ids.shipmentRequest1],
);
const shipmentId = shipment1.rows[0]?.id;
assert.ok(shipmentId, "Ready case must create a shipment.");

const routeSnapshot = await database.query<Row<{
  pickup_address_text: string | null;
  dropoff_address_text: string | null;
  pickup_lat: number | null;
  pickup_lng: number | null;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
}>>(
  `select pickup_address_text, dropoff_address_text, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng
   from public.shipments where id = $1`,
  [shipmentId],
);
assert.equal(
  routeSnapshot.rows[0]?.pickup_address_text,
  "Atatürk Caddesi No: 25, Konak, İzmir, Türkiye",
  "Shipment must snapshot the laboratory pickup address.",
);
assert.equal(
  routeSnapshot.rows[0]?.dropoff_address_text,
  "Bağdat Caddesi No: 100, Kadıköy, İstanbul, Türkiye",
  "Shipment must snapshot the clinic delivery address.",
);
assert.equal(routeSnapshot.rows[0]?.pickup_lat, 38.4237, "Shipment must copy laboratory latitude.");
assert.equal(routeSnapshot.rows[0]?.dropoff_lng, 29.0648, "Shipment must copy clinic longitude.");

const shipment2 = await database.query<Row<{ id: string }>>(
  `select public.dentaya_create_case_shipment($1, null, $2) as id`,
  [ids.caseId, ids.shipmentRequest2],
);
assert.equal(
  shipment2.rows[0]?.id,
  shipmentId,
  "Creating another shipment while one is active must be idempotent.",
);

await expectFailure(
  "second active shipment unique index",
  () => database.query(
    `insert into public.shipments(
      case_id, from_org_id, to_org_id, tracking_code, status, created_by, client_request_id
    ) values ($1, $2, $3, 'DYA-RC11-DUP', 'created', $4, gen_random_uuid())`,
    [ids.caseId, ids.labOrg, ids.clinicOrg, ids.clinicUser],
  ),
  /shipments_one_active_per_case_idx|duplicate key/i,
);

await database.query(`select public.dentaya_assign_courier($1, $2)`, [shipmentId, ids.courierOrg]);

await database.exec("set role authenticated");
await asUser(ids.courierUser);
assert.equal((await database.query(`select id from public.shipments where id = $1`, [shipmentId])).rows.length, 0, "A driver cannot list a shipment awaiting dispatch.");
assert.equal((await database.query(`update public.shipments set courier_driver_id = $2 where id = $1 returning id`, [shipmentId, ids.driver])).rows.length, 0, "A driver cannot self-assign an untouched shipment.");
assert.deepEqual((await database.query<{id:string}>(`select id from public.courier_drivers`)).rows.map(row => row.id), [ids.driver], "A driver can read only their own driver profile.");
await asUser(ids.courierManager);
assert.equal((await database.query(`select id from public.courier_drivers`)).rows.length, 2, "A dispatcher can list drivers in their network.");
await expectFailure(
  "pickup without driver",
  () => database.query(`update public.shipments set status = 'picked_up' where id = $1`, [shipmentId]),
  /Select a courier driver before pickup/i,
);

const dispatch = await database.query<{courier_name:string}>(
  `update public.shipments set courier_driver_id = $2 where id = $1 returning courier_name`,
  [shipmentId, ids.driver],
);
assert.equal(dispatch.rows[0]?.courier_name, 'Pilot Sürücü', 'Driver identity must come from the assigned profile');

await asUser(ids.otherCourier);
assert.equal((await database.query(`select id from public.shipments where id = $1`, [shipmentId])).rows.length, 0, "A driver cannot read another driver's shipment in the same organization.");
assert.equal((await database.query(`select id from public.shipment_events where shipment_id = $1`, [shipmentId])).rows.length, 0, "A driver cannot read the other shipment's history.");
await expectFailure("unassigned driver route read/write", () => database.query(
  `select public.dentaya_record_route_snapshot($1, 100, 50, 100, 50, null, null)`, [shipmentId],
), /shipment access denied/i);
assert.equal((await database.query(`update public.shipments set status = 'picked_up' where id = $1 returning id`, [shipmentId])).rows.length, 0, "A driver cannot advance another driver's shipment.");

await asUser(ids.courierUser);
assert.equal((await database.query(`select id from public.shipments where id = $1`, [shipmentId])).rows.length, 1, "An assigned driver can read their shipment.");
assert.equal((await database.query(`select id from public.patients where id = $1`, [ids.patient])).rows.length, 0, "A courier has no independent access to the shipment patient's record.");
assert.equal((await database.query(`select id from public.cases where id = $1`, [ids.caseId])).rows.length, 0, "A courier has no independent access to the shipment's case record.");
await expectFailure("assigned driver cannot change assignment", () => database.query(
  `update public.shipments set courier_driver_id = $2 where id = $1`, [shipmentId, ids.otherDriver],
), /only courier management/i);
await expectFailure("assigned driver cannot rewrite protected fields", () => database.query(
  `update public.shipments set pickup_lat = 40 where id = $1`, [shipmentId],
), /permission denied/i);
await expectFailure("assigned driver cannot cancel shipment", () => database.query(
  `update public.shipments set status = 'cancelled' where id = $1`, [shipmentId],
), /only courier management/i);

await expectFailure(
  "courier cannot publish location for another organization",
  () => database.query(
    `insert into public.courier_locations(
      shipment_id, courier_org_id, courier_driver_id, latitude, longitude, accuracy_m, recorded_at, created_by
    ) values ($1, $2, $3, 38.4237, 27.1428, 8, now(), $4)`,
    [shipmentId, ids.clinicOrg, ids.driver, ids.courierUser],
  ),
  /organization does not match/i,
);

await database.query(
  `insert into public.courier_locations(
    shipment_id, courier_org_id, courier_driver_id, latitude, longitude, accuracy_m, recorded_at, created_by
  ) values ($1, $2, $3, 38.4237, 27.1428, 8, now() - interval '2 minutes', $4)`,
  [shipmentId, ids.courierOrg, ids.driver, ids.courierUser],
);

await database.query(`update public.shipments set status = 'picked_up' where id = $1`, [shipmentId]);
await database.exec("reset role");
assert.equal(await caseStatus(), "shipped", "Pickup must synchronize the case to shipped.");

await database.query(`update public.shipments set status = 'in_transit' where id = $1`, [shipmentId]);
await database.query(
  `insert into public.courier_locations(
    shipment_id, courier_org_id, courier_driver_id, latitude, longitude, accuracy_m, recorded_at, created_by
  ) values ($1, $2, $3, 38.4300, 27.1550, 7, now(), $4)`,
  [shipmentId, ids.courierOrg, ids.driver, ids.courierUser],
);

await database.query(
  `select public.dentaya_record_route_snapshot($1, 470000, 18000, 455000, 17400, now() + interval '4 hours 50 minutes', 'encoded-polyline')`,
  [shipmentId],
);

const routeMetrics = await database.query<Row<{
  planned_distance_meters: number | null;
  planned_duration_seconds: number | null;
  remaining_distance_meters: number | null;
  remaining_duration_seconds: number | null;
}>>(
  `select planned_distance_meters, planned_duration_seconds, remaining_distance_meters, remaining_duration_seconds
   from public.shipments where id = $1`,
  [shipmentId],
);
assert.equal(routeMetrics.rows[0]?.planned_distance_meters, 470000, "Planned route distance must be persisted.");
assert.equal(routeMetrics.rows[0]?.remaining_duration_seconds, 17400, "Remaining ETA duration must be persisted.");

await database.query(
  `select public.dentaya_record_route_snapshot($1, 470000, 18000, 12000, 600, now() + interval '10 minutes', 'encoded-polyline-near')`,
  [shipmentId],
);

const etaNotification = await database.query<Row<{ count: number }>>(
  `select count(*)::int as count
   from public.notifications
   where organization_id = $1
     and entity_id = $2
     and title = 'Kurye yaklaşıyor'`,
  [ids.clinicOrg, shipmentId],
);
assert.equal(etaNotification.rows[0]?.count, 1, "Crossing the 15-minute dropoff window must notify the clinic exactly once.");

await database.query(
  `select public.dentaya_record_route_snapshot($1, 470000, 18000, 6000, 300, now() + interval '5 minutes', 'encoded-polyline-nearer')`,
  [shipmentId],
);
const etaNotificationDedupe = await database.query<Row<{ count: number }>>(
  `select count(*)::int as count
   from public.notifications
   where organization_id = $1
     and entity_id = $2
     and title = 'Kurye yaklaşıyor'`,
  [ids.clinicOrg, shipmentId],
);
assert.equal(etaNotificationDedupe.rows[0]?.count, 1, "ETA refreshes inside the threshold must not duplicate the arrival notification.");

await expectFailure(
  "delivery without proof",
  () => database.query(`update public.shipments set status = 'delivered' where id = $1`, [shipmentId]),
  /Delivery proof is required/i,
);

await database.exec("set role authenticated");
await asUser(ids.otherCourier);
await expectFailure("other driver cannot complete delivery", () => database.query(
  `select public.dentaya_complete_delivery($1, 'Pilot Klinik')`, [shipmentId],
), /only courier management or the assigned driver/i);
const proofPhotoPath = `shipments/${shipmentId}/proof/receipt.jpg`;
assert.equal((await database.query<{accessible:boolean}>(`select public.can_access_dentaya_object($1) as accessible`, [proofPhotoPath])).rows[0]?.accessible, false);
await asUser(ids.courierUser);
await expectFailure("courier cannot insert raw proof", () => database.query(
  `insert into public.shipment_delivery_proofs(shipment_id, recipient_name, created_by) values ($1, 'Pilot Klinik', $2)`, [shipmentId, ids.courierUser],
), /permission denied/i);
await expectFailure("missing proof photo cannot be attached", () => database.query(
  `select public.dentaya_complete_delivery($1, 'Pilot Klinik', null, null, $2)`, [shipmentId, proofPhotoPath],
), /needs an uploaded file/i);
await database.query(`insert into storage.objects(id, bucket_id, name, owner_id) values (gen_random_uuid(), 'dentaya-files', $1, $2)`, [proofPhotoPath, ids.courierUser]);
await database.query(
  `select public.dentaya_complete_delivery($1, 'Pilot Klinik Resepsiyon', '4821', 'Hasarsız teslim edildi.', $2)`,
  [shipmentId, proofPhotoPath],
);
assert.equal((await database.query(`delete from storage.objects where name = $1 returning id`, [proofPhotoPath])).rows.length, 0, 'A saved receipt photo cannot be removed by its uploader.');
const shipmentHistory = await database.query<{event_type:string; to_status:string; actor_id:string}>(`select event_type, to_status, actor_id from public.shipment_events where shipment_id = $1 order by occurred_at`, [shipmentId]);
assert.deepEqual(shipmentHistory.rows, [
  {event_type:'created', to_status:'created', actor_id:ids.clinicUser},
  {event_type:'network_changed', to_status:'pickup_requested', actor_id:ids.clinicUser},
  {event_type:'driver_changed', to_status:'pickup_requested', actor_id:ids.courierManager},
  {event_type:'status_changed', to_status:'picked_up', actor_id:ids.courierUser},
  {event_type:'status_changed', to_status:'in_transit', actor_id:ids.courierUser},
  {event_type:'status_changed', to_status:'delivered', actor_id:ids.courierUser},
]);
await asUser(ids.otherCourier);
assert.equal((await database.query(`select id from public.shipment_delivery_proofs where shipment_id = $1`, [shipmentId])).rows.length, 0, 'Other drivers cannot see receipt records.');
assert.equal((await database.query(`select id from public.courier_locations where shipment_id = $1`, [shipmentId])).rows.length, 0, 'Other drivers cannot see location telemetry.');
await asUser(ids.clinicUser);
assert.equal((await database.query(`select id from public.shipments where id = $1 and status = 'delivered'`, [shipmentId])).rows.length, 1, 'The recipient clinic can track its delivered shipment.');
await database.exec("reset role");
assert.equal(await caseStatus(), "delivered", "Delivery proof completion must synchronize the case to delivered.");

const delivered = await database.query<Row<{
  pickup_at: string | null;
  delivered_at: string | null;
  actual_distance_meters: number | null;
  actual_duration_seconds: number | null;
  remaining_distance_meters: number | null;
}>>(
  `select pickup_at::text, delivered_at::text, actual_distance_meters, actual_duration_seconds, remaining_distance_meters
   from public.shipments where id = $1`,
  [shipmentId],
);
assert.ok(delivered.rows[0]?.pickup_at, "pickup_at must be stamped by the database.");
assert.ok(delivered.rows[0]?.delivered_at, "delivered_at must be stamped by the database.");
assert.ok((delivered.rows[0]?.actual_distance_meters ?? 0) > 0, "Actual courier distance must be derived from live locations.");
assert.equal(delivered.rows[0]?.remaining_distance_meters, 0, "Delivered shipment must have zero remaining distance.");

const deliveryProof = await database.query<Row<{
  recipient_name: string;
  confirmation_code_last4: string | null;
  delivery_note: string | null;
}>>(
  `select recipient_name, confirmation_code_last4, delivery_note
   from public.shipment_delivery_proofs where shipment_id = $1`,
  [shipmentId],
);
assert.equal(deliveryProof.rows[0]?.recipient_name, "Pilot Klinik Resepsiyon", "Delivery proof recipient must be stored.");
assert.equal(deliveryProof.rows[0]?.confirmation_code_last4, "4821", "Only the masked confirmation suffix must remain readable.");

await expectFailure(
  "delivered shipment regression",
  () => database.query(`update public.shipments set status = 'in_transit' where id = $1`, [shipmentId]),
  /Invalid DentAYA shipment transition/i,
);

await expectFailure(
  "delivered case regression",
  () => database.query(`update public.cases set status = 'qc' where id = $1`, [ids.caseId]),
  /Invalid DentAYA case transition/i,
);

const summary = await database.query<Row<{
  case_status: string;
  shipment_status: string;
  versions: number;
  reviews: number;
  events: number;
}>>(`
  select
    c.status as case_status,
    s.status as shipment_status,
    (select count(*)::int from public.design_versions v where v.project_id = '${ids.project}') as versions,
    (select count(*)::int from public.case_design_reviews r where r.case_id = '${ids.caseId}') as reviews,
    (select count(*)::int from public.case_events e where e.case_id = '${ids.caseId}') as events
  from public.cases c
  join public.shipments s on s.case_id = c.id
  where c.id = '${ids.caseId}'
`);

assert.deepEqual(
  {
    case_status: summary.rows[0]?.case_status,
    shipment_status: summary.rows[0]?.shipment_status,
    versions: summary.rows[0]?.versions,
    reviews: summary.rows[0]?.reviews,
  },
  { case_status: "delivered", shipment_status: "delivered", versions: 2, reviews: 2 },
);

// Real SQL/RLS checks for versioned pilot evidence.
await asUser(ids.clinicUser);
const validationArgs: unknown[] = [ids.clinicOrg,"D-04","PILOT-01/r1","1.0.0-rc.33","synthetic","passed","Reloaded mesh equals the source mesh","Mesh coordinates and FDI remain unchanged","report://CAD-001/SHA256-test","",12,"none","",ids.caseId,null];
const recordValidation = (args:unknown[]) => database.query<{id:string}>(`select public.dentaya_record_validation_run(${args.map((_,i)=>"$"+(i+1)).join(",")}) as id`,args);
const validation1=(await recordValidation(validationArgs)).rows[0].id;
assert.ok(validation1);
await expectFailure("empty acceptance criteria",()=>recordValidation(validationArgs.map((v,i)=>i===6?"":v)));
await expectFailure("clinical evidence without authorization reference",()=>recordValidation(validationArgs.map((v,i)=>i===4?"prospective":v)));
await expectFailure("critical finding cannot pass",()=>recordValidation(validationArgs.map((v,i)=>i===11?"critical":v)));
await expectFailure("failed result needs a correction plan",()=>recordValidation(validationArgs.map((v,i)=>i===5?"failed":v)));
await asUser(ids.labUser);
await expectFailure("other organization cannot add evidence",()=>recordValidation(validationArgs),/permission denied/i);
await expectFailure("cross organization correction",()=>recordValidation(validationArgs.map((v,i)=>i===0?ids.labOrg:i===14?validation1:v)),/does not match/i);
await asUser(ids.courierUser);
await expectFailure("courier cannot add clinical evidence",()=>recordValidation(validationArgs),/permission denied/i);
await asUser(ids.clinicUser);
await expectFailure("wrong release correction",()=>recordValidation(validationArgs.map((v,i)=>i===3?"1.0.0-rc.32":i===14?validation1:v)),/does not match/i);
const correctionArgs=validationArgs.map((v,i)=>i===5?"blocked":i===12?"Repeat after the calibration report is reviewed":i===14?validation1:v);
const validation2=(await recordValidation(correctionArgs)).rows[0].id;
await expectFailure("duplicate correction branch",()=>recordValidation(correctionArgs),/unique|duplicate/i);
await expectFailure("immutable evidence update",()=>database.query("update public.validation_runs set observed_result='Altered evidence' where id=$1",[validation1]),/append-only/i);
await expectFailure("immutable evidence delete",()=>database.query("delete from public.validation_runs where id=$1",[validation1]),/append-only/i);
await database.exec("set role authenticated");
await expectFailure("direct insert cannot forge evidence",()=>database.query("insert into public.validation_runs select * from public.validation_runs where id=$1",[validation1]),/permission denied/i);
const evidenceRows=await database.query<{id:string;created_by:string;supersedes:string|null}>("select id,created_by,supersedes from public.validation_runs order by created_at,id");
assert.equal(evidenceRows.rows.length,2);assert.ok(evidenceRows.rows.every(r=>r.created_by===ids.clinicUser));assert.equal(evidenceRows.rows.find(r=>r.id===validation2)?.supersedes,validation1);
await asUser(ids.labUser);
assert.equal((await database.query("select id from public.validation_runs")).rows.length,0,"RLS must isolate clinic evidence");
await database.exec("reset role");
await database.query("update public.memberships set role='assistant' where organization_id=$1 and user_id=$2",[ids.clinicOrg,ids.clinicUser]);
await asUser(ids.clinicUser);
await expectFailure("assistant has no write permission",()=>recordValidation(validationArgs),/permission denied/i);
await database.query("update public.memberships set role='dentist' where organization_id=$1 and user_id=$2",[ids.clinicOrg,ids.clinicUser]);

// Exercise the optimistic writes used by the operational screens against real
// triggers and RLS. An inaccessible/stale update returns no rows, not success.
await database.exec("set role authenticated");
await asUser(ids.clinicUser);
const finance = (await database.query<{ id: string; version: string }>(`
  insert into public.clinic_case_finance(case_id,clinic_org_id,patient_price,discount_amount,paid_amount,currency,payment_status,created_by)
  values ($1,$2,1234.56,34.56,200.25,'EUR','partial',$3) returning id,updated_at::text as version
`, [ids.caseId, ids.clinicOrg, ids.clinicUser])).rows[0];
const firstFinanceWrite = await database.query(`
  update public.clinic_case_finance set paid_amount=300.25,updated_by=$1
  where id=$2 and clinic_org_id=$3 and updated_at=$4::timestamptz returning id
`, [ids.clinicUser, finance.id, ids.clinicOrg, finance.version]);
assert.equal(firstFinanceWrite.rows.length, 1);
assert.equal((await database.query(`
  update public.clinic_case_finance set paid_amount=400.25
  where id=$1 and clinic_org_id=$2 and updated_at=$3::timestamptz returning id
`, [finance.id, ids.clinicOrg, finance.version])).rows.length, 0, "A stale financial editor cannot overwrite another session's receipt");
const persistedFinance = (await database.query<{ currency: string; paid_amount: string; created_by: string }>("select currency,paid_amount,created_by from public.clinic_case_finance where id=$1", [finance.id])).rows[0];
assert.equal(persistedFinance.currency, "EUR", "Editing does not relabel existing currency as TRY");
assert.equal(Number(persistedFinance.paid_amount), 300.25, "Receipt cents survive PostgreSQL numeric storage");
assert.equal(persistedFinance.created_by, ids.clinicUser, "The original creator remains immutable");
await expectFailure("financial receipts cannot exceed the net price", () => database.query("update public.clinic_case_finance set paid_amount=1200.01 where id=$1", [finance.id]), /check constraint/i);
await asUser(ids.labUser);
assert.equal((await database.query("select id from public.clinic_case_finance where id=$1", [finance.id])).rows.length, 0, "Laboratory users cannot read patient receipts");
assert.equal((await database.query("update public.clinic_case_finance set paid_amount=0 where id=$1 returning id", [finance.id])).rows.length, 0, "A zero-row financial update is an authorization failure for the UI");
const quote = (await database.query<{ id: string; version: string }>(`
  insert into public.lab_case_quotes(case_id,clinic_org_id,lab_org_id,amount,currency,status,created_by)
  values ($1,$2,$3,432.10,'USD','sent',$4) returning id,updated_at::text as version
`, [ids.caseId, ids.clinicOrg, ids.labOrg, ids.labUser])).rows[0];
assert.equal((await database.query("update public.lab_case_quotes set amount=500.55 where id=$1 and updated_at=$2::timestamptz returning id", [quote.id, quote.version])).rows.length, 1);
assert.equal((await database.query("update public.lab_case_quotes set amount=600 where id=$1 and updated_at=$2::timestamptz returning id", [quote.id, quote.version])).rows.length, 0, "Stale quotes cannot overwrite newer laboratory prices");
await asUser(ids.clinicUser);
assert.equal((await database.query("update public.lab_case_quotes set amount=0 where id=$1 returning id", [quote.id])).rows.length, 0, "The clinic can read a laboratory quote but cannot rewrite it");

const appointmentStart = "2026-12-15T10:00:00Z";
const adjacentStart = "2026-12-15T10:30:00Z";
const overlappingStart = "2026-12-15T10:29:00Z";
const appointmentRequestId = "00000000-0000-4000-8000-000000000901";
function bookSlot(date: string, status = "scheduled", request: string | null = null) {
  return database.query<{ id: string; version: string }>(`
    insert into public.appointments(organization_id,patient_id,scheduled_at,status,created_by,client_request_id)
    values ($1,$2,$3::timestamptz,$4,$5,$6) returning id,updated_at::text as version
  `, [ids.clinicOrg, ids.patient, date, status, ids.clinicUser, request]);
}

const appointment = (await bookSlot(appointmentStart, "scheduled", appointmentRequestId)).rows[0];
const adjacent = (await bookSlot(adjacentStart)).rows[0];
assert.ok(adjacent.id, "Adjacent slots are allowed");
assert.ok((await bookSlot(overlappingStart, "cancelled")).rows[0].id, "Inactive slots may overlap");
await assert.rejects(() => bookSlot(overlappingStart), { code: "23P01" });
await assert.rejects(() => bookSlot(appointmentStart, "scheduled", appointmentRequestId), { code: "23505" });
await assert.rejects(
  () => database.query("update public.appointments set scheduled_at=$1 where id=$2", [overlappingStart, adjacent.id]),
  { code: "23P01" },
);
assert.equal((await database.query("update public.appointments set status='confirmed' where id=$1 and organization_id=$2 and updated_at=$3::timestamptz returning id", [appointment.id, ids.clinicOrg, appointment.version])).rows.length, 1);
assert.equal((await database.query("update public.appointments set status='cancelled' where id=$1 and organization_id=$2 and updated_at=$3::timestamptz returning id", [appointment.id, ids.clinicOrg, appointment.version])).rows.length, 0, "A stale appointment action cannot silently cancel a changed record");
await asUser(ids.labUser);
assert.equal((await database.query("update public.appointments set status='cancelled' where id=$1 returning id", [appointment.id])).rows.length, 0, "Laboratory role cannot modify the clinic calendar");
await assert.rejects(() => bookSlot(appointmentStart), { code: "42501" }, "An inaccessible slot must not report a collision");
await assert.rejects(() => database.query("select * from dentaya_appointments_private.patient_schedule_locks"), { code: "42501" });
await asUser(ids.clinicUser);
await database.query("update public.appointments set status='cancelled' where id=$1", [appointment.id]);
assert.ok((await bookSlot(appointmentStart)).rows[0].id, "Cancellation frees the interval");
await database.exec("reset role");

// Exercise the RC64 membership and typed workspace authority with authenticated
// PostgreSQL sessions, including requests sent directly to the RPC and tables.
const educationOwner = "00000000-0000-4000-8000-000000000a01";
const invitedAccount = "00000000-0000-4000-8000-000000000a02";
const wrongAccount = "00000000-0000-4000-8000-000000000a03";
const inviteEmail = "invited-workspace@dentaya.test";
await database.query(
  "insert into auth.users(id,email,email_confirmed_at) values ($1,'education-owner@dentaya.test',now()),($2,$3,null),($4,'different-workspace@dentaya.test',now())",
  [educationOwner, invitedAccount, inviteEmail, wrongAccount],
);
await database.query("update public.memberships set role='owner' where organization_id=$1 and user_id=$2", [ids.labOrg, ids.labUser]);
await database.exec("set role authenticated");
await asUser(educationOwner);
const educationOrg = (await database.query<{ id: string }>(
  "select public.create_my_organization('DentAYA Eğitim', 'academic') as id",
)).rows[0].id;
assert.equal((await database.query<{ org_type: string }>("select org_type from public.organizations where id=$1", [educationOrg])).rows[0].org_type, "academic");
await expectFailure(
  "An account already belonging to an active organization cannot create a second one",
  () => database.query("select public.create_my_organization('Başka Bir Kurum', 'courier')"),
  /already has an active organization/i,
);
await expectFailure(
  "Changing the organization type cannot grant production CAD access",
  () => database.query("update public.organizations set org_type='laboratory' where id=$1", [educationOrg]),
  /immutable/i,
);
await expectFailure(
  "An academic owner cannot create patients",
  () => database.query(
    "insert into public.patients(owning_org_id,first_name,last_name,created_by) values ($1,'Synthetic','Fixture',$2)",
    [educationOrg, educationOwner],
  ),
  /row-level security/i,
);
assert.equal((await database.query("select id from public.cases where id=$1", [ids.caseId])).rows.length, 0);

type WorkspaceInvite = { token: string; invite_id: string };
type WorkspaceJoin = { organization_id: string; role: string; already_accepted: boolean };
const issueWorkspaceInvite = async (orgId: string, role: string, email = inviteEmail) => (
  await database.query<{ result: WorkspaceInvite }>("select public.dentaya_create_team_invite($1,$2,$3,7) as result", [orgId, email, role])
).rows[0].result;
const joinWorkspace = async (token: string) => (
  await database.query<{ result: WorkspaceJoin }>("select public.dentaya_accept_team_invite($1) as result", [token])
).rows[0].result;

await expectFailure("An academic owner cannot invite technicians",
  () => issueWorkspaceInvite(educationOrg, "technician"), /role is not valid/i);
await expectFailure("An owner cannot invite users into another organization",
  () => issueWorkspaceInvite(ids.labOrg, "admin"), /administrator access required/i);

const oldEducationInvite = await issueWorkspaceInvite(educationOrg, "admin");
const educationInvite = await issueWorkspaceInvite(educationOrg, "admin");
await asUser(wrongAccount);
await expectFailure("An invitation belongs to the intended account",
  () => joinWorkspace(educationInvite.token), /email does not match/i);
await asUser(invitedAccount);
await expectFailure("The invite recipient must verify their email address",
  () => joinWorkspace(educationInvite.token), /confirmed email address is required/i);
await database.exec("reset role");
await database.query("update auth.users set email_confirmed_at=now() where id=$1", [invitedAccount]);
await database.exec("set role authenticated");
await expectFailure("Generating a new invitation invalidates the earlier token",
  () => joinWorkspace(oldEducationInvite.token), /invalid or expired/i);
assert.equal((await joinWorkspace(educationInvite.token)).role, "admin");
await expectFailure("An administrator cannot invite additional administrators",
  () => issueWorkspaceInvite(educationOrg, "admin", "additional-admin@dentaya.test"), /only owner/i);

await asUser(ids.labUser);
const labTeamInvite = await issueWorkspaceInvite(ids.labOrg, "technician");
await asUser(invitedAccount);
assert.equal((await joinWorkspace(labTeamInvite.token)).organization_id, ids.labOrg);
const memberships = await database.query<{ organization_id: string; role: string }>(
  "select organization_id,role from public.memberships where user_id=$1 and status='active'", [invitedAccount],
);
assert.equal(memberships.rows.length, 2, "The invitation retains the existing academic membership");
assert.ok(memberships.rows.some(row => row.organization_id === educationOrg && row.role === "admin"));
assert.ok(memberships.rows.some(row => row.organization_id === ids.labOrg && row.role === "technician"));

const academicRoster = await database.query<{ membership_id: string; user_id: string }>(
  "select membership_id,user_id from public.dentaya_team_members($1)", [educationOrg],
);
assert.equal(academicRoster.rows.length, 2);
assert.ok(academicRoster.rows.every(row => [educationOwner, invitedAccount].includes(row.user_id)));
assert.equal((await database.query("select * from public.dentaya_team_members($1)", [ids.labOrg])).rows.length, 0);
assert.equal((await database.query("select * from public.dentaya_team_members()")).rows.length, 0);
await expectFailure("Unscoped invitations are unavailable for multi-workspace accounts",
  () => database.query("select public.dentaya_create_team_invite('legacy@dentaya.test','viewer',7)"), /select an organization/i);

const invitedMembership = academicRoster.rows.find(row => row.user_id === invitedAccount)!.membership_id;
await expectFailure("A different organization cannot suspend an academic membership", async () => {
  await asUser(ids.labUser);
  return database.query("select public.dentaya_set_team_member_status($1,'suspended')", [invitedMembership]);
}, /administrator access required/i);
await asUser(educationOwner);
await database.query("select public.dentaya_set_team_member_role($1,'viewer')", [invitedMembership]);
await asUser(invitedAccount);
assert.deepEqual(await joinWorkspace(educationInvite.token), {
  organization_id: educationOrg,
  organization_name: "DentAYA Eğitim",
  role: "viewer",
  already_accepted: true,
});
await asUser(educationOwner);
await database.query("select public.dentaya_set_team_member_status($1,'suspended')", [invitedMembership]);
await asUser(invitedAccount);
await expectFailure("A used invitation cannot reactivate a suspended membership",
  () => joinWorkspace(educationInvite.token), /membership is inactive/i);
assert.equal((await database.query("select * from public.dentaya_team_members($1)", [educationOrg])).rows.length, 0);

const designAssetPath = `cases/${ids.caseId}/design/workspace-fixture.stl`;
const writeDesignObject = (userId: string) => database.query(
  "insert into storage.objects(id,bucket_id,name,owner_id) values (gen_random_uuid(),'dentaya-files',$1,$2)",
  [designAssetPath, userId],
);
const writeDesignAttachment = (userId: string) => database.query(
  "insert into public.attachments(case_id,patient_id,storage_bucket,storage_path,file_name,category,created_by) values ($1,$2,'dentaya-files',$3,'workspace-fixture.stl','design',$4) returning id",
  [ids.caseId, ids.patient, designAssetPath, userId],
);
await asUser(ids.clinicUser);
await expectFailure("A clinic cannot write CAD objects into a case it is allowed to review",
  () => writeDesignObject(ids.clinicUser), /row-level security/i);
await expectFailure("A clinic cannot create CAD attachment records",
  () => writeDesignAttachment(ids.clinicUser), /row-level security/i);
await asUser(ids.labUser);
await writeDesignObject(ids.labUser);
assert.equal((await writeDesignAttachment(ids.labUser)).rows.length, 1, "The assigned lab can publish approval outputs");
await asUser(ids.clinicUser);
assert.equal((await database.query("select id from storage.objects where name=$1", [designAssetPath])).rows.length, 1,
  "The clinic can still read the shared design for its case");
await asUser(ids.courierUser);
assert.equal((await database.query("select id from public.patients where id=$1", [ids.patient])).rows.length, 0);
assert.equal((await database.query("select id from public.scan_sessions where patient_id=$1", [ids.patient])).rows.length, 0);
assert.equal((await database.query("select id from public.clinic_case_finance where id=$1", [finance.id])).rows.length, 0);
assert.equal((await database.query("select id from public.lab_case_quotes where id=$1", [quote.id])).rows.length, 0);
assert.equal((await database.query("select id from public.design_projects where case_id=$1", [ids.caseId])).rows.length, 0);
await database.exec("reset role");

// A network manager links a real invited courier to a new or existing driver profile.
const newDriverAccount = "00000000-0000-4000-8000-000000000b01";
const legacyDriverAccount = "00000000-0000-4000-8000-000000000b02";
const suspendedDriverAccount = "00000000-0000-4000-8000-000000000b03";
const legacyProfileId = "00000000-0000-4000-8000-000000000b04";
const newDriverMembership = "00000000-0000-4000-8000-000000000b11";
const legacyDriverMembership = "00000000-0000-4000-8000-000000000b12";
const suspendedDriverMembership = "00000000-0000-4000-8000-000000000b13";
await database.query(`
  insert into auth.users(id,email) values
    ($1,'new-driver@dentaya.test'),($2,'legacy-driver@dentaya.test'),($3,'suspended-driver@dentaya.test')
`, [newDriverAccount, legacyDriverAccount, suspendedDriverAccount]);
await database.query(`
  insert into public.memberships(id, organization_id, user_id, role, status) values
    ($1,$2,$3,'courier','active'),($4,$2,$5,'courier','active'),($6,$2,$7,'courier','suspended')
`, [newDriverMembership, ids.courierOrg, newDriverAccount, legacyDriverMembership, legacyDriverAccount, suspendedDriverMembership, suspendedDriverAccount]);
await database.query(`
  insert into public.courier_drivers(id, organization_id, full_name, vehicle_type, status)
  values ($1,$2,'Existing driver profile','car','assigned')
`, [legacyProfileId, ids.courierOrg]);

await database.exec("set role authenticated");
const listDriverCandidates = (orgId = ids.courierOrg) => database.query<{ membership_id: string; email: string }>(
  "select membership_id, email from public.dentaya_list_courier_driver_candidates($1)", [orgId],
);
const linkDriver = async (membershipId: string, driverId: string | null = null, orgId = ids.courierOrg) => (
  await database.query<{ id: string }>(`
    select public.dentaya_link_courier_driver_profile($1,$2,'  Verified Courier  ','van',' 34 TEST  ',$3) as id
  `, [orgId, membershipId, driverId])
).rows[0].id;

await asUser(ids.courierUser);
await expectFailure("A normal courier cannot list candidates", () => listDriverCandidates(), /COURIER_PROFILE_MANAGER_REQUIRED/i);
await expectFailure("A normal courier cannot link another account", () => linkDriver(newDriverMembership), /COURIER_PROFILE_MANAGER_REQUIRED/i);
await asUser(educationOwner);
await expectFailure("An owner of an academic organization cannot use courier enrollment",
  () => listDriverCandidates(educationOrg), /COURIER_PROFILE_MANAGER_REQUIRED/i);
await asUser(ids.courierManager);
const profileCandidates = (await listDriverCandidates()).rows;
assert.deepEqual(new Set(profileCandidates.map(row => row.membership_id)), new Set([newDriverMembership, legacyDriverMembership]));
assert.ok(profileCandidates.some(row => row.email === "new-driver@dentaya.test"), "Use the invited account's real auth email in the roster");
await expectFailure("A dispatcher cannot read another organization's courier candidates",
  () => listDriverCandidates(educationOrg), /COURIER_PROFILE_MANAGER_REQUIRED/i);
await expectFailure("Suspended members cannot be linked",
  () => linkDriver(suspendedDriverMembership), /COURIER_PROFILE_ACTIVE_MEMBER_REQUIRED/i);
await expectFailure("A membership in another organization cannot be linked",
  () => linkDriver(invitedMembership), /COURIER_PROFILE_ACTIVE_MEMBER_REQUIRED/i);
await expectFailure("Direct writes cannot bypass identity verification",
  () => database.query("update public.courier_drivers set user_id=$1 where id=$2", [newDriverAccount, legacyProfileId]), /permission denied/i);
await expectFailure("Direct inserts cannot bypass driver linkage",
  () => database.query("insert into public.courier_drivers(organization_id,user_id,full_name) values ($1,$2,'Other')", [ids.courierOrg, newDriverAccount]), /permission denied/i);

const freshLinkedProfileId = await linkDriver(newDriverMembership);
assert.equal(await linkDriver(newDriverMembership), freshLinkedProfileId, "A request replay cannot create a new profile");
const freshProfile = (await database.query<{
  user_id: string; full_name: string; plate: string; status: string;
}>("select user_id,full_name,plate,status from public.courier_drivers where id=$1", [freshLinkedProfileId])).rows[0];
assert.deepEqual(freshProfile, { user_id: newDriverAccount, full_name: "Verified Courier", plate: "34 TEST", status: "available" });
assert.deepEqual((await listDriverCandidates()).rows.map(row => row.membership_id), [legacyDriverMembership]);
await expectFailure("The same account cannot be attached to a different profile",
  () => linkDriver(newDriverMembership, legacyProfileId), /COURIER_PROFILE_ALREADY_LINKED/i);

assert.equal(await linkDriver(legacyDriverMembership, legacyProfileId), legacyProfileId, "Legacy profile ID survives linking");
assert.equal(await linkDriver(legacyDriverMembership, legacyProfileId), legacyProfileId, "Legacy link retry is idempotent");
const existingProfile = (await database.query<{ user_id: string; status: string }>(
  "select user_id,status from public.courier_drivers where id=$1", [legacyProfileId],
)).rows[0];
assert.deepEqual(existingProfile, { user_id: legacyDriverAccount, status: "assigned" });
assert.equal((await listDriverCandidates()).rows.length, 0);
await asUser(newDriverAccount);
assert.deepEqual((await database.query<{ id: string }>("select id from public.courier_drivers")).rows.map(row => row.id), [freshLinkedProfileId],
  "A newly linked account still reads only its own profile");
assert.equal((await database.query("select id from public.shipments where id=$1", [shipmentId])).rows.length, 0);
await database.exec("reset role");

console.log(
  JSON.stringify(
    {
      status: "pass",
      scenario: "clinic → lab → CAD → ready → route → live courier → ETA alert → delivery proof → delivered",
      migrations: migrationFiles.length,
      finalCaseStatus: summary.rows[0]?.case_status,
      finalShipmentStatus: summary.rows[0]?.shipment_status,
      designVersions: summary.rows[0]?.versions,
      designReviews: summary.rows[0]?.reviews,
      caseEvents: summary.rows[0]?.events,
      validationEvidence: { records:2, immutable:true, organizationIsolation:true, actorFromSession:true, crossVersionCorrectionsRejected:true, criticalCannotPass:true, clinicalReferencesRequired:true },
      logisticsIsolation: { assignedDriverOnly: true, dispatcherAssignment: true, directWriteScopes: true, patientAndCasePrivacy: true, immutableProofPhoto: true, eventActors: true },
      operationalRecords: { financialConflictRejection: true, exactCurrencyAndCents: true, patientReceiptPrivacy: true, appointmentConflictRejection: true, adjacentSlotsAllowed: true, appointmentRetryIdentity: true, appointmentGuardPrivate: true, zeroRowIsNotSuccess: true },
      workspaceIsolation: { academicBootstrap: true, organizationTypeImmutable: true, clinicDesignWritesDenied: true, multiMembershipByInvitation: true, scopedRoster: true, invalidRoleRejected: true, courierClinicalDataDenied: true, replayPreservesRoleAndSuspension: true },
      courierProfileLinking: { managerOnly: true, unlinkedActiveAccountsOnly: true, directWritesRejected: true, idempotent: true, legacyProfilePreserved: true, individualScopePreserved: true },
      guardsVerified: [
        "clinic cannot accept lab case",
        "illegal case transition rejected",
        "review decision is final",
        "stale design submission rejected",
        "organization route address snapshotted",
        "second active shipment rejected",
        "pickup without driver rejected",
        "cross-organization courier location rejected",
        "route metrics persisted",
        "15-minute ETA notification emitted once",
        "delivery without proof rejected",
        "delivery proof recorded",
        "shipment regression rejected",
        "delivered case regression rejected",
      ],
    },
    null,
    2,
  ),
);

await database.close();
