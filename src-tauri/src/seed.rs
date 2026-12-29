use duckdb::Connection;
use serde_json::{json, Value};

use crate::models::WeftError;

pub fn seed_initial_workspace(_conn: &Connection) -> Result<(), WeftError> {
    // Weft starts with a clean blank slate on first launch.
    // Users can explicitly load the sample workspace via `seed_demo_workspace`.
    Ok(())
}

pub fn seed_demo_workspace(conn: &Connection) -> Result<(), WeftError> {
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM trackers", [], |r| r.get(0))
        .map_err(|e| WeftError::Internal(format!("Failed to check trackers count: {e}")))?;

    if count > 0 {
        return Err(WeftError::Conflict(
            "Workspace already contains trackers. Reset the workspace first to load demo data.".to_string(),
        ));
    }

    conn.execute("BEGIN TRANSACTION", [])
        .map_err(|e| WeftError::Internal(format!("Failed to begin seed tx: {e}")))?;

    let res = seed_inner(conn).and_then(|()| {
        conn.execute(
            "INSERT OR IGNORE INTO weft_meta (key, value) VALUES ('demo_seeded', 'true')",
            [],
        )
        .map(|_| ())
        .map_err(|e| WeftError::Internal(format!("Failed to record demo_seeded flag: {e}")))
    });
    match res {
        Ok(()) => {
            conn.execute("COMMIT", [])
                .map_err(|e| WeftError::Internal(format!("Failed to commit seed tx: {e}")))?;
            Ok(())
        }
        Err(e) => {
            let _ = conn.execute("ROLLBACK", []);
            Err(e)
        }
    }
}

fn seed_inner(conn: &Connection) -> Result<(), WeftError> {
    // 1. Seed 13 shared_entities across staff, partner, device (12 active + 1 inactive historical)
    let entities = vec![
        ("ent_staff_elena", "staff", "Elena Vance", json!({"role": "Lead Field Engineer", "shift": "Day", "badge": "S88-014"}), true),
        ("ent_staff_marcus", "staff", "Marcus Chen", json!({"role": "QA & Calibration Tech", "shift": "Day", "badge": "S88-021"}), true),
        ("ent_staff_priya", "staff", "Priya Nair", json!({"role": "Night Operations Lead", "shift": "Night", "badge": "S88-037"}), true),
        ("ent_staff_tobias", "staff", "Tobias Reed", json!({"role": "Logistics Coordinator", "shift": "Swing", "badge": "S88-042"}), true),
        ("ent_staff_legacy", "staff", "Arthur Pendelton", json!({"role": "Former Calibration Lead", "shift": "Day", "badge": "S88-003"}), false),
        ("ent_partner_nordic", "partner", "Nordic Photonics GmbH", json!({"tier": "Tier-1", "region": "EU-North", "slaHours": 24}), true),
        ("ent_partner_kestrel", "partner", "Kestrel Avionics Ltd", json!({"tier": "Strategic", "region": "UK", "slaHours": 12}), true),
        ("ent_partner_solaris", "partner", "Solaris Metrology Inc", json!({"tier": "Tier-2", "region": "US-West", "slaHours": 48}), true),
        ("ent_partner_apex", "partner", "Apex Field Robotics", json!({"tier": "Tier-1", "region": "APAC", "slaHours": 24}), true),
        ("ent_dev_lidar_01", "device", "LidarRig-X4 #001", json!({"serial": "LRX4-2025-001", "firmware": "v4.2.1", "location": "Bay A"}), true),
        ("ent_dev_lidar_02", "device", "LidarRig-X4 #002", json!({"serial": "LRX4-2025-002", "firmware": "v4.2.0", "location": "Bay B"}), true),
        ("ent_dev_spec_09", "device", "SpecSense-Pro #009", json!({"serial": "SSP-2024-009", "firmware": "v3.8.4", "location": "Cleanroom 2"}), true),
        ("ent_dev_thermo_04", "device", "ThermoProbe-M2 #004", json!({"serial": "TPM2-2025-004", "firmware": "v2.1.0", "location": "Lab 1"}), true),
    ];

    for (id, etype, name, meta, active) in entities {
        conn.execute(
            "INSERT INTO shared_entities (entity_id, entity_type, display_name, meta_json, is_active) VALUES (?, ?, ?, ?, ?)",
            duckdb::params![id, etype, name, meta.to_string(), active],
        )
        .map_err(|e| WeftError::Internal(format!("Seed entity insert failed: {e}")))?;
    }

    // 2. Seed 3 operational trackers
    let trackers = vec![
        (
            "trk_rma",
            "device_rma_dispatch",
            "Device RMA Dispatch",
            "Track field unit returns, triage severity, partner SLAs, and outbound repair dispatch.",
            "active",
            "2026-12-01T08:00:00Z",
        ),
        (
            "trk_shift",
            "shift_handover_log",
            "Shift Handover Log",
            "Structured operational baton pass between day, swing, and night floor leads.",
            "active",
            "2026-12-02T09:00:00Z",
        ),
        (
            "trk_cal",
            "lab_equipment_calibration",
            "Lab Equipment Calibration",
            "Traceable metrology calibration runs, drift ppm readings, and compliance certificates.",
            "active",
            "2026-12-03T10:00:00Z",
        ),
    ];

    for (id, slug, name, desc, status, created_at) in trackers {
        conn.execute(
            "INSERT INTO trackers (tracker_id, slug, name, description, status, created_at) VALUES (?, ?, ?, ?, ?, CAST(? AS TIMESTAMP))",
            duckdb::params![id, slug, name, desc, status, created_at],
        )
        .map_err(|e| WeftError::Internal(format!("Seed tracker insert failed: {e}")))?;
    }

    // 3. Seed fields for all 3 trackers
    let fields: Vec<(&str, &str, &str, &str, &str, &str, Value, bool, i32)> = vec![
        // Device RMA Dispatch
        ("fld_rma_code", "trk_rma", "rma_code", "RMA Code", "text", "text", json!({"placeholder": "RMA-2048", "pattern": "^RMA-\\d{4,}$", "unique": true}), true, 0),
        ("fld_rma_device", "trk_rma", "device", "Device Unit", "entity_ref", "combobox", json!({"entityType": "device"}), true, 1),
        ("fld_rma_partner", "trk_rma", "partner", "Customer Partner", "entity_ref", "combobox", json!({"entityType": "partner"}), true, 2),
        ("fld_rma_severity", "trk_rma", "severity", "Severity", "select", "radio_pills", json!({
            "options": [
                {"value": "low", "label": "Low", "tone": "neutral", "marker": "circle"},
                {"value": "medium", "label": "Medium", "tone": "warning", "marker": "triangle"},
                {"value": "high", "label": "High", "tone": "danger", "marker": "diamond"},
                {"value": "critical", "label": "Critical", "tone": "danger", "marker": "cross"}
            ]
        }), true, 3),
        ("fld_rma_status", "trk_rma", "rma_status", "Workflow Status", "select", "radio_pills", json!({
            "options": [
                {"value": "intake", "label": "Intake", "tone": "neutral", "marker": "square"},
                {"value": "diagnosing", "label": "Diagnosing", "tone": "accent", "marker": "triangle"},
                {"value": "repaired", "label": "Repaired", "tone": "positive", "marker": "circle"},
                {"value": "dispatched", "label": "Dispatched", "tone": "positive", "marker": "diamond"},
                {"value": "scrapped", "label": "Scrapped", "tone": "danger", "marker": "cross"}
            ]
        }), true, 4),
        ("fld_rma_tech", "trk_rma", "assigned_tech", "Assigned Technician", "entity_ref", "combobox", json!({"entityType": "staff", "stickyDefault": true}), false, 5),
        ("fld_rma_cost", "trk_rma", "repair_cost_usd", "Repair Cost (USD)", "number", "auto", json!({"min": 0, "max": 100000, "placeholder": "0.00"}), false, 6),
        ("fld_rma_warranty", "trk_rma", "warranty_covered", "Warranty Covered", "boolean", "checkbox", json!({"defaultValue": true}), false, 7),
        ("fld_rma_received", "trk_rma", "received_date", "Received Date", "date", "auto", json!({"stickyDefault": true}), true, 8),
        ("fld_rma_notes", "trk_rma", "fault_notes", "Fault & Triage Notes", "textarea", "textarea", json!({"placeholder": "Observed symptoms, optical alignment, board serial..."}), false, 9),

        // Shift Handover Log
        ("fld_sh_date", "trk_shift", "shift_date", "Shift Date", "date", "auto", json!({"stickyDefault": true}), true, 0),
        ("fld_sh_window", "trk_shift", "shift_window", "Shift Window", "select", "radio_pills", json!({
            "options": [
                {"value": "day", "label": "Day (06-14)", "tone": "accent", "marker": "circle"},
                {"value": "swing", "label": "Swing (14-22)", "tone": "warning", "marker": "triangle"},
                {"value": "night", "label": "Night (22-06)", "tone": "neutral", "marker": "square"}
            ]
        }), true, 1),
        ("fld_sh_out", "trk_shift", "outgoing_lead", "Outgoing Lead", "entity_ref", "combobox", json!({"entityType": "staff", "stickyDefault": true}), true, 2),
        ("fld_sh_in", "trk_shift", "incoming_lead", "Incoming Lead", "entity_ref", "combobox", json!({"entityType": "staff"}), true, 3),
        ("fld_sh_line", "trk_shift", "line_status", "Floor Status", "select", "radio_pills", json!({
            "options": [
                {"value": "nominal", "label": "Nominal", "tone": "positive", "marker": "circle"},
                {"value": "degraded", "label": "Degraded", "tone": "warning", "marker": "triangle"},
                {"value": "halted", "label": "Halted", "tone": "danger", "marker": "cross"}
            ]
        }), true, 4),
        ("fld_sh_inc", "trk_shift", "open_incidents", "Open Incidents", "number", "auto", json!({"min": 0, "max": 500, "defaultValue": 0}), true, 5),
        ("fld_sh_safe", "trk_shift", "safety_check_passed", "Safety Sweep Passed", "boolean", "checkbox", json!({"defaultValue": true}), true, 6),
        ("fld_sh_notes", "trk_shift", "handover_notes", "Handover Briefing", "textarea", "textarea", json!({"placeholder": "Active holds, pending shipments, bay readiness..."}), true, 7),

        // Lab Equipment Calibration
        ("fld_cal_cert", "trk_cal", "cert_number", "Certificate No.", "text", "text", json!({"placeholder": "CAL-2026-001", "pattern": "^CAL-\\d{4}-\\d{3}$", "unique": true}), true, 0),
        ("fld_cal_equip", "trk_cal", "equipment", "Equipment Unit", "entity_ref", "combobox", json!({"entityType": "device"}), true, 1),
        ("fld_cal_tech", "trk_cal", "technician", "Calibrating Tech", "entity_ref", "combobox", json!({"entityType": "staff", "stickyDefault": true}), true, 2),
        ("fld_cal_res", "trk_cal", "cal_result", "Result", "select", "radio_pills", json!({
            "options": [
                {"value": "pass", "label": "Pass", "tone": "positive", "marker": "circle"},
                {"value": "adjusted", "label": "Adjusted", "tone": "warning", "marker": "triangle"},
                {"value": "fail", "label": "Fail", "tone": "danger", "marker": "cross"}
            ]
        }), true, 3),
        ("fld_cal_drift", "trk_cal", "drift_ppm", "Measured Drift (ppm)", "number", "auto", json!({"min": -500, "max": 500, "placeholder": "0.0"}), true, 4),
        ("fld_cal_at", "trk_cal", "calibrated_at", "Calibrated Timestamp", "datetime", "auto", json!({}), true, 5),
        ("fld_cal_due", "trk_cal", "next_due_date", "Next Due Date", "date", "auto", json!({}), true, 6),
        ("fld_cal_std", "trk_cal", "traceable_std", "NIST/ISO Traceable", "boolean", "checkbox", json!({"defaultValue": true}), false, 7),
        ("fld_cal_notes", "trk_cal", "notes", "Bench Notes", "textarea", "textarea", json!({"placeholder": "Reference gas/cell, ambient temp, adjustment notes..."}), false, 8),
    ];

    for (id, tid, key, label, ftype, istyle, cfg, req, sort_order) in fields {
        conn.execute(
            "INSERT INTO tracker_fields (field_id, tracker_id, field_key, label, field_type, input_style, config_json, is_required, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            duckdb::params![id, tid, key, label, ftype, istyle, cfg.to_string(), req, sort_order],
        )
        .map_err(|e| WeftError::Internal(format!("Seed field insert failed: {e}")))?;
    }

    // 4. Seed Quick-Log presets with hotkeys
    let presets = vec![
        ("prs_rma_1", "trk_rma", "Warranty Intake", json!({"severity": "medium", "rma_status": "intake", "warranty_covered": true}), Some("1")),
        ("prs_rma_2", "trk_rma", "Critical Escalation", json!({"severity": "critical", "rma_status": "diagnosing", "warranty_covered": false}), Some("2")),
        ("prs_rma_3", "trk_rma", "Cleared & Dispatched", json!({"severity": "low", "rma_status": "dispatched", "warranty_covered": true}), Some("3")),
        ("prs_sh_1", "trk_shift", "Nominal Day Handover", json!({"shift_window": "day", "line_status": "nominal", "open_incidents": 0, "safety_check_passed": true}), Some("1")),
        ("prs_sh_2", "trk_shift", "Degraded Night Alert", json!({"shift_window": "night", "line_status": "degraded", "open_incidents": 2, "safety_check_passed": true}), Some("2")),
        ("prs_cal_1", "trk_cal", "Standard Pass", json!({"cal_result": "pass", "drift_ppm": 0.4, "traceable_std": true}), Some("1")),
        ("prs_cal_2", "trk_cal", "Adjusted & Verified", json!({"cal_result": "adjusted", "traceable_std": true}), Some("2")),
    ];

    for (id, tid, label, defaults, hotkey) in presets {
        conn.execute(
            "INSERT INTO tracker_presets (preset_id, tracker_id, label, default_values_json, hotkey) VALUES (?, ?, ?, ?, ?)",
            duckdb::params![id, tid, label, defaults.to_string(), hotkey],
        )
        .map_err(|e| WeftError::Internal(format!("Seed preset insert failed: {e}")))?;
    }

    // 5. Seed 18 realistic records + audit logs (7 RMA + 6 Shift + 5 Calibration)
    let seed_records: Vec<(&str, &str, Value, &str, &str)> = vec![
        ("rec_rma_01", "trk_rma", json!({
            "rma_code": "RMA-2041", "device": "ent_dev_lidar_01", "partner": "ent_partner_nordic",
            "severity": "high", "rma_status": "dispatched", "assigned_tech": "ent_staff_elena",
            "repair_cost_usd": 420.0, "warranty_covered": true, "received_date": "2026-12-10",
            "fault_notes": "Intermittent galvo mirror jitter above 45C; replaced flexure mount and re-aligned."
        }), "Elena Vance", "2026-12-10T09:15:00Z"),
        ("rec_rma_02", "trk_rma", json!({
            "rma_code": "RMA-2042", "device": "ent_dev_spec_09", "partner": "ent_partner_kestrel",
            "severity": "critical", "rma_status": "diagnosing", "assigned_tech": "ent_staff_marcus",
            "repair_cost_usd": 1280.0, "warranty_covered": false, "received_date": "2026-12-14",
            "fault_notes": "UV deuterium lamp ignition failure on cold start; PSU ripple exceeds spec."
        }), "Marcus Chen", "2026-12-14T11:30:00Z"),
        ("rec_rma_03", "trk_rma", json!({
            "rma_code": "RMA-2043", "device": "ent_dev_lidar_02", "partner": "ent_partner_apex",
            "severity": "medium", "rma_status": "repaired", "assigned_tech": "ent_staff_elena",
            "repair_cost_usd": 215.5, "warranty_covered": true, "received_date": "2026-12-16",
            "fault_notes": "Sealed IP67 gasket compression wear; swapped O-ring kit and pressure-tested."
        }), "Elena Vance", "2026-12-16T14:20:00Z"),
        ("rec_rma_04", "trk_rma", json!({
            "rma_code": "RMA-2044", "device": "ent_dev_thermo_04", "partner": "ent_partner_solaris",
            "severity": "low", "rma_status": "intake", "assigned_tech": "ent_staff_tobias",
            "repair_cost_usd": 0.0, "warranty_covered": true, "received_date": "2026-12-19",
            "fault_notes": "Routine probe cable strain-relief split; awaiting bench slot."
        }), "Tobias Reed", "2026-12-19T16:05:00Z"),
        ("rec_rma_05", "trk_rma", json!({
            "rma_code": "RMA-2045", "device": "ent_dev_lidar_01", "partner": "ent_partner_kestrel",
            "severity": "high", "rma_status": "diagnosing", "assigned_tech": "ent_staff_marcus",
            "repair_cost_usd": 640.0, "warranty_covered": false, "received_date": "2026-12-20",
            "fault_notes": "CAN-bus transceiver ESD spike after field harness short."
        }), "Marcus Chen", "2026-12-20T10:40:00Z"),
        ("rec_rma_06", "trk_rma", json!({
            "rma_code": "RMA-2046", "device": "ent_dev_spec_09", "partner": "ent_partner_nordic",
            "severity": "medium", "rma_status": "dispatched", "assigned_tech": "ent_staff_legacy",
            "repair_cost_usd": 310.0, "warranty_covered": true, "received_date": "2026-11-28",
            "fault_notes": "Historical unit serviced prior to Arthur's retirement; retains entity name in view."
        }), "Arthur Pendelton", "2026-11-28T15:10:00Z"),
        ("rec_rma_07", "trk_rma", json!({
            "rma_code": "RMA-2047", "device": "ent_dev_thermo_04", "partner": "ent_partner_apex",
            "severity": "critical", "rma_status": "scrapped", "assigned_tech": "ent_staff_elena",
            "repair_cost_usd": 0.0, "warranty_covered": false, "received_date": "2026-12-21",
            "fault_notes": "Saltwater ingress corroded main ADC board beyond economical repair."
        }), "Elena Vance", "2026-12-21T17:45:00Z"),

        // 6 Shift Handover records
        ("rec_sh_01", "trk_shift", json!({
            "shift_date": "2026-12-19", "shift_window": "day",
            "outgoing_lead": "ent_staff_elena", "incoming_lead": "ent_staff_tobias",
            "line_status": "nominal", "open_incidents": 0, "safety_check_passed": true,
            "handover_notes": "Bay A burn-in rig running steady; all Nordic Photonics crates sealed for morning pickup."
        }), "Elena Vance", "2026-12-19T14:00:00Z"),
        ("rec_sh_02", "trk_shift", json!({
            "shift_date": "2026-12-19", "shift_window": "swing",
            "outgoing_lead": "ent_staff_tobias", "incoming_lead": "ent_staff_priya",
            "line_status": "degraded", "open_incidents": 1, "safety_check_passed": true,
            "handover_notes": "Cleanroom 2 RH drifted to 54%; dehumidifier purge initiated, monitor overnight."
        }), "Tobias Reed", "2026-12-19T22:00:00Z"),
        ("rec_sh_03", "trk_shift", json!({
            "shift_date": "2026-12-20", "shift_window": "night",
            "outgoing_lead": "ent_staff_priya", "incoming_lead": "ent_staff_marcus",
            "line_status": "nominal", "open_incidents": 0, "safety_check_passed": true,
            "handover_notes": "Cleanroom 2 stabilized at 41% RH by 02:30Z. Overnight firmware soak tests passed."
        }), "Priya Nair", "2026-12-20T06:00:00Z"),
        ("rec_sh_04", "trk_shift", json!({
            "shift_date": "2026-12-21", "shift_window": "day",
            "outgoing_lead": "ent_staff_marcus", "incoming_lead": "ent_staff_tobias",
            "line_status": "nominal", "open_incidents": 1, "safety_check_passed": true,
            "handover_notes": "Completed 4 calibration certs; RMA-2045 waiting on replacement transceiver reel."
        }), "Marcus Chen", "2026-12-21T14:05:00Z"),
        ("rec_sh_05", "trk_shift", json!({
            "shift_date": "2026-12-22", "shift_window": "night",
            "outgoing_lead": "ent_staff_priya", "incoming_lead": "ent_staff_elena",
            "line_status": "halted", "open_incidents": 3, "safety_check_passed": false,
            "handover_notes": "Power sag tripped Bay B chiller interlock at 03:15Z; line paused pending facilities reset."
        }), "Priya Nair", "2026-12-22T06:10:00Z"),
        ("rec_sh_06", "trk_shift", json!({
            "shift_date": "2026-12-23", "shift_window": "day",
            "outgoing_lead": "ent_staff_elena", "incoming_lead": "ent_staff_tobias",
            "line_status": "nominal", "open_incidents": 0, "safety_check_passed": true,
            "handover_notes": "Bay B chiller breaker replaced and verified under full thermal load."
        }), "Elena Vance", "2026-12-23T14:02:00Z"),

        // 5 Lab Equipment Calibration records
        ("rec_cal_01", "trk_cal", json!({
            "cert_number": "CAL-2026-001", "equipment": "ent_dev_lidar_01", "technician": "ent_staff_marcus",
            "cal_result": "pass", "drift_ppm": 1.2, "calibrated_at": "2026-12-11T10:00:00Z",
            "next_due_date": "2027-06-11", "traceable_std": true,
            "notes": "100m optical range target verified within +/- 1.5 ppm."
        }), "Marcus Chen", "2026-12-11T10:12:00Z"),
        ("rec_cal_02", "trk_cal", json!({
            "cert_number": "CAL-2026-002", "equipment": "ent_dev_lidar_02", "technician": "ent_staff_marcus",
            "cal_result": "adjusted", "drift_ppm": 14.8, "calibrated_at": "2026-12-17T09:30:00Z",
            "next_due_date": "2027-06-17", "traceable_std": true,
            "notes": "Post-RMA re-zeroed azimuth encoder offset; post-trim drift 0.6 ppm."
        }), "Marcus Chen", "2026-12-17T09:50:00Z"),
        ("rec_cal_03", "trk_cal", json!({
            "cert_number": "CAL-2026-003", "equipment": "ent_dev_spec_09", "technician": "ent_staff_elena",
            "cal_result": "fail", "drift_ppm": 82.4, "calibrated_at": "2026-12-14T13:15:00Z",
            "next_due_date": "2026-12-28", "traceable_std": true,
            "notes": "Wavelength linearity out of tolerance at 254nm Hg line; flagged for lamp service."
        }), "Elena Vance", "2026-12-14T13:30:00Z"),
        ("rec_cal_04", "trk_cal", json!({
            "cert_number": "CAL-2026-004", "equipment": "ent_dev_thermo_04", "technician": "ent_staff_marcus",
            "cal_result": "pass", "drift_ppm": -0.9, "calibrated_at": "2026-12-20T15:00:00Z",
            "next_due_date": "2027-12-20", "traceable_std": true,
            "notes": "Triple-point water cell check nominal."
        }), "Marcus Chen", "2026-12-20T15:15:00Z"),
        ("rec_cal_05", "trk_cal", json!({
            "cert_number": "CAL-2026-005", "equipment": "ent_dev_lidar_01", "technician": "ent_staff_legacy",
            "cal_result": "pass", "drift_ppm": 0.3, "calibrated_at": "2026-11-25T11:00:00Z",
            "next_due_date": "2027-05-25", "traceable_std": true,
            "notes": "Baseline pre-shipment certificate signed off by Arthur Pendelton."
        }), "Arthur Pendelton", "2026-11-25T11:10:00Z"),
    ];

    for (rec_id, trk_id, data, actor, ts) in seed_records {
        conn.execute(
            "INSERT INTO records (record_id, tracker_id, data_json, created_by, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, CAST(? AS TIMESTAMP), CAST(? AS TIMESTAMP), NULL)",
            duckdb::params![rec_id, trk_id, data.to_string(), actor, ts, ts],
        )
        .map_err(|e| WeftError::Internal(format!("Seed record insert failed: {e}")))?;

        let mut diff_map = serde_json::Map::new();
        if let Some(obj) = data.as_object() {
            for (k, v) in obj {
                diff_map.insert(k.clone(), json!({"old": Value::Null, "new": v}));
            }
        }
        conn.execute(
            "INSERT INTO record_audit_log (record_id, tracker_id, action, changed_by, diff_json, changed_at) VALUES (?, ?, 'CREATE', ?, ?, CAST(? AS TIMESTAMP))",
            duckdb::params![rec_id, trk_id, actor, Value::Object(diff_map).to_string(), ts],
        )
        .map_err(|e| WeftError::Internal(format!("Seed audit insert failed: {e}")))?;
    }

    Ok(())
}
