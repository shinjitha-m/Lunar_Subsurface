import sqlite3
import os
import random

DB_PATH = "lunar_radar.db"

if os.path.exists(DB_PATH):
    os.remove(DB_PATH)

conn = sqlite3.connect(DB_PATH)
c = conn.cursor()

c.executescript("""
PRAGMA foreign_keys = ON;

CREATE TABLE Artemis_Site_Assessment (
    site_id       INTEGER PRIMARY KEY AUTOINCREMENT,
    site_name     TEXT    NOT NULL UNIQUE,
    latitude      REAL    NOT NULL,
    longitude     REAL    NOT NULL,
    region        TEXT,
    priority_rank INTEGER CHECK (priority_rank BETWEEN 1 AND 10),
    access_score  INTEGER,
    illumination_hours REAL,
    comms_score   INTEGER,
    isru_score    INTEGER CHECK (isru_score BETWEEN 0 AND 100),
    hazard_load   INTEGER CHECK (hazard_load BETWEEN 0 AND 100),
    confidence_overall REAL,
    water_ice_probability REAL,
    created_at    TEXT DEFAULT (datetime('now'))
);

CREATE TABLE Radar_Observation (
    observation_id      TEXT    PRIMARY KEY,
    site_id             INTEGER NOT NULL,
    orbit_number        INTEGER NOT NULL,
    radar_mode          TEXT    NOT NULL CHECK (radar_mode IN ('S-band','X-band')),
    frequency_ghz       REAL    NOT NULL,
    incidence_angle_deg REAL    NOT NULL,
    resolution_m        REAL    NOT NULL,
    h_intensity         REAL    NOT NULL,
    v_intensity         REAL    NOT NULL,
    cpr_value           REAL    NOT NULL,
    snr_db              REAL    NOT NULL,
    observation_date    TEXT    DEFAULT (datetime('now')),
    FOREIGN KEY (site_id) REFERENCES Artemis_Site_Assessment(site_id) ON DELETE CASCADE
);

CREATE TABLE Signal_Characteristics (
    characteristic_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    observation_id      TEXT    NOT NULL,
    dielectric_constant REAL    NOT NULL,
    roughness_index     REAL    NOT NULL,
    resource_probability REAL   NOT NULL CHECK (resource_probability BETWEEN 0 AND 1),
    cpr_value           REAL    NOT NULL,
    measured_at         TEXT    DEFAULT (datetime('now')),
    FOREIGN KEY (observation_id) REFERENCES Radar_Observation(observation_id) ON DELETE CASCADE
);

CREATE TABLE Subsurface_Feature (
    feature_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    observation_id    TEXT    NOT NULL,
    site_id           INTEGER NOT NULL,
    feature_type      TEXT    NOT NULL CHECK (feature_type IN
                          ('Water_Ice','Buried_Boulder','Bedrock','Void','Regolith_Discontinuity')),
    estimated_depth_m REAL    NOT NULL CHECK (estimated_depth_m >= 0),
    confidence_score  REAL    NOT NULL CHECK (confidence_score BETWEEN 0 AND 1),
    diameter_m        REAL    NOT NULL CHECK (diameter_m > 0),
    x_pos             INTEGER,
    y_pos             INTEGER,
    detected_at       TEXT    DEFAULT (datetime('now')),
    FOREIGN KEY (observation_id) REFERENCES Radar_Observation(observation_id) ON DELETE CASCADE,
    FOREIGN KEY (site_id) REFERENCES Artemis_Site_Assessment(site_id) ON DELETE CASCADE
);

CREATE TABLE ISRU_Opportunity (
    opportunity_id    INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id           INTEGER NOT NULL,
    resource_type     TEXT    NOT NULL,
    description       TEXT,
    feasibility_score REAL    NOT NULL CHECK (feasibility_score BETWEEN 0 AND 1),
    priority_rank     INTEGER CHECK (priority_rank BETWEEN 1 AND 10),
    identified_at     TEXT    DEFAULT (datetime('now')),
    FOREIGN KEY (site_id) REFERENCES Artemis_Site_Assessment(site_id) ON DELETE CASCADE
);

CREATE TABLE Spatial_Reference (
    reference_id      INTEGER PRIMARY KEY AUTOINCREMENT,
    observation_id    TEXT    NOT NULL,
    min_latitude      REAL    NOT NULL,
    max_latitude      REAL    NOT NULL,
    min_longitude     REAL    NOT NULL,
    max_longitude     REAL    NOT NULL,
    coverage_area_km2 REAL,
    FOREIGN KEY (observation_id) REFERENCES Radar_Observation(observation_id) ON DELETE CASCADE
);

CREATE TABLE Feature_Exclusion_Rule (
    rule_id              INTEGER PRIMARY KEY AUTOINCREMENT,
    feature_type         TEXT    NOT NULL,
    confidence_threshold REAL    NOT NULL CHECK (confidence_threshold BETWEEN 0 AND 1),
    depth_threshold_m    REAL    NOT NULL CHECK (depth_threshold_m >= 0),
    reason               TEXT,
    created_at           TEXT    DEFAULT (datetime('now')),
    UNIQUE (feature_type, confidence_threshold, depth_threshold_m)
);

CREATE TABLE Mission_Plan (
    plan_id         INTEGER PRIMARY KEY AUTOINCREMENT,
    mission_name    TEXT    NOT NULL,
    primary_site_id INTEGER,
    backup_site_id  INTEGER,
    planned_date    TEXT,
    status          TEXT    DEFAULT 'Planning'
                    CHECK (status IN ('Planning','Approved','In_Progress','Completed','Cancelled')),
    notes           TEXT,
    created_at      TEXT    DEFAULT (datetime('now')),
    FOREIGN KEY (primary_site_id) REFERENCES Artemis_Site_Assessment(site_id) ON DELETE SET NULL,
    FOREIGN KEY (backup_site_id)  REFERENCES Artemis_Site_Assessment(site_id) ON DELETE SET NULL
);

CREATE TABLE Audit_Log (
    log_id      INTEGER PRIMARY KEY AUTOINCREMENT,
    table_name  TEXT    NOT NULL,
    record_id   INTEGER NOT NULL,
    action      TEXT    NOT NULL CHECK (action IN ('INSERT','UPDATE','DELETE')),
    old_values  TEXT,
    new_values  TEXT,
    modified_by TEXT,
    modified_at TEXT    DEFAULT (datetime('now'))
);

CREATE INDEX idx_site_coords ON Artemis_Site_Assessment(latitude, longitude);
CREATE INDEX idx_obs_site    ON Radar_Observation(site_id);
CREATE INDEX idx_obs_orbit   ON Radar_Observation(orbit_number);
CREATE INDEX idx_sig_obs     ON Signal_Characteristics(observation_id);
CREATE INDEX idx_feat_obs    ON Subsurface_Feature(observation_id);
CREATE INDEX idx_feat_site   ON Subsurface_Feature(site_id);
CREATE INDEX idx_feat_type   ON Subsurface_Feature(feature_type);
CREATE INDEX idx_feat_depth  ON Subsurface_Feature(estimated_depth_m);
CREATE INDEX idx_isru_site   ON ISRU_Opportunity(site_id);
CREATE INDEX idx_spatial_obs ON Spatial_Reference(observation_id);
CREATE INDEX idx_mp_status   ON Mission_Plan(status);
CREATE INDEX idx_audit_table ON Audit_Log(table_name);

CREATE VIEW v_site_risk_matrix AS
    SELECT
        s.site_name,
        ROUND(AVG(sig.cpr_value), 3)      AS avg_cpr,
        COUNT(f.feature_id)               AS detected_features,
        ROUND(AVG(f.confidence_score), 3) AS model_confidence,
        s.isru_score,
        s.hazard_load
    FROM Artemis_Site_Assessment s
    JOIN Radar_Observation r        ON r.site_id          = s.site_id
    JOIN Signal_Characteristics sig ON sig.observation_id = r.observation_id
    LEFT JOIN Subsurface_Feature f  ON f.observation_id   = r.observation_id
    GROUP BY s.site_name
    ORDER BY model_confidence DESC;

CREATE VIEW v_isru_ranking AS
    SELECT
        s.site_name,
        ROUND(AVG(sig.cpr_value), 3)           AS avg_cpr,
        ROUND(AVG(sig.dielectric_constant), 2)  AS avg_dielectric,
        SUM(CASE WHEN f.feature_type='Water_Ice' THEN 1 ELSE 0 END) AS ice_indicators,
        s.isru_score
    FROM Signal_Characteristics sig
    JOIN Radar_Observation r       ON r.observation_id = sig.observation_id
    JOIN Artemis_Site_Assessment s ON s.site_id        = r.site_id
    LEFT JOIN Subsurface_Feature f ON f.observation_id = r.observation_id
    GROUP BY s.site_name
    HAVING ice_indicators > 0
    ORDER BY avg_dielectric ASC, avg_cpr ASC;
""")

sites = [
    ("Shackleton Rim A",    -89.53,  31.1, "South Pole", 2, 72, 84, 79, 78, 48, 0.84, 0.76),
    ("Faustini Saddle",     -87.31,  84.6, "South Pole", 3, 65, 61, 74, 83, 41, 0.86, 0.83),
    ("Haworth Bench",       -87.82,  12.4, "South Pole", 5, 52, 56, 66, 64, 62, 0.77, 0.58),
    ("de Gerlache Ridge",   -88.67, -68.9, "South Pole", 4, 74, 78, 83, 74, 45, 0.81, 0.71),
    ("Connecting Ridge",    -89.02, -47.2, "South Pole", 1, 81, 88, 86, 86, 38, 0.89, 0.87),
    ("Malapert Massif",     -85.99,   3.8, "South Pole", 6, 49, 73, 91, 61, 72, 0.74, 0.44),
    ("Nobile Rim",          -85.31,  54.5, "South Pole", 7, 68, 69, 76, 71, 54, 0.79, 0.79),
    ("Shoemaker Floor",     -88.05,  46.9, "South Pole", 8, 44, 39, 57, 58, 76, 0.72, 0.52),
    ("Shackleton Interior", -89.76,  11.6, "South Pole", 1, 35, 24, 49, 91, 44, 0.93, 0.91),
    ("Amundsen Basin",      -84.89,  76.4, "South Pole", 9, 58, 53, 62, 67, 59, 0.76, 0.63),
]

c.executemany("""
    INSERT INTO Artemis_Site_Assessment
        (site_name, latitude, longitude, region, priority_rank,
         access_score, illumination_hours, comms_score,
         isru_score, hazard_load, confidence_overall, water_ice_probability)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
""", sites)

c.execute("SELECT site_id, site_name FROM Artemis_Site_Assessment")
site_map = {row[1]: row[0] for row in c.fetchall()}

observations = [
    ("LSB_00222_1CD", "Shackleton Rim A", 222, "X-band", 7.14, 42.8, 7.5, 0.72, 0.43, 0.61, 23.8, "2009-07-13 01:31:39"),
    ("LSB_00226_1CD", "Shackleton Rim A", 226, "X-band", 7.14, 47.4, 7.5, 0.88, 0.49, 0.56, 25.4, "2009-07-13 09:28:59"),
    ("LSB_00234_1CD", "Faustini Saddle", 234, "X-band", 7.14, 38.1, 7.5, 0.64, 0.31, 0.49, 20.9, "2009-07-14 01:23:51"),
    ("LSB_00236_1CD", "Faustini Saddle", 236, "X-band", 7.14, 39.5, 7.5, 0.66, 0.33, 0.51, 21.2, "2009-07-14 05:22:31"),
    ("LSB_00246_1CD", "Haworth Bench", 246, "X-band", 7.14, 51.2, 7.5, 0.77, 0.52, 0.68, 18.6, "2009-07-15 01:16:07"),
    ("LSB_00248_1CD", "Haworth Bench", 248, "X-band", 7.14, 49.1, 7.5, 0.79, 0.54, 0.71, 19.2, "2009-07-15 05:14:46"),
    ("LSB_00250_1CD", "de Gerlache Ridge", 250, "X-band", 7.14, 45.6, 7.5, 0.69, 0.38, 0.55, 22.1, "2009-07-15 09:13:25"),
    ("LSB_00260_1CD", "de Gerlache Ridge", 260, "X-band", 7.14, 43.2, 7.5, 0.67, 0.36, 0.53, 21.8, "2009-07-16 05:00:59"),
    ("LSB_00262_1CD", "Connecting Ridge", 262, "X-band", 7.14, 36.9, 7.5, 0.58, 0.25, 0.43, 26.2, "2009-07-16 08:59:37"),
    ("LSB_00287_1CD", "Connecting Ridge", 287, "X-band", 7.14, 37.5, 7.5, 0.60, 0.27, 0.45, 25.8, "2009-07-18 10:42:37"),
    ("LSB_00314_1CD", "Shackleton Interior", 314, "X-band", 7.14, 33.2, 7.5, 0.51, 0.21, 0.41, 27.4, "2009-07-20 00:00:00"),
    ("LSB_00316_1CD", "Shackleton Interior", 316, "X-band", 7.14, 31.8, 7.5, 0.53, 0.22, 0.43, 26.9, "2009-07-20 03:58:39"),
]

for obs in observations:
    obs_id, site_name, orbit, mode, freq, inc, res, h, v, cpr, snr, date = obs
    site_id = site_map[site_name]
    c.execute("""
        INSERT INTO Radar_Observation
            (observation_id, site_id, orbit_number, radar_mode, frequency_ghz,
             incidence_angle_deg, resolution_m, h_intensity, v_intensity,
             cpr_value, snr_db, observation_date)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
    """, (obs_id, site_id, orbit, mode, freq, inc, res, h, v, cpr, snr, date))
    
    # Add signal characteristics
    c.execute("""
        INSERT INTO Signal_Characteristics
            (observation_id, dielectric_constant, roughness_index, resource_probability, cpr_value)
        VALUES (?,?,?,?,?)
    """, (obs_id, random.uniform(2.5, 4.5), random.uniform(0.1, 0.5), random.uniform(0.3, 0.9), cpr))

    # Add some features
    feature_types = ['Water_Ice','Buried_Boulder','Bedrock','Void','Regolith_Discontinuity']
    for _ in range(random.randint(3, 8)):
        f_type = random.choice(feature_types)
        c.execute("""
            INSERT INTO Subsurface_Feature
                (observation_id, site_id, feature_type, estimated_depth_m, confidence_score, diameter_m, x_pos, y_pos)
            VALUES (?,?,?,?,?,?,?,?)
        """, (obs_id, site_id, f_type, random.uniform(0.5, 6.0), random.uniform(0.6, 0.95), random.uniform(1, 10), random.randint(0, 100), random.randint(0, 100)))

conn.commit()
conn.close()
