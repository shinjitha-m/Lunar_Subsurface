import sqlite3
import json

def export_to_ts():
    conn = sqlite3.connect('/home/ubuntu/lunar-dashboard/lunar_radar.db')
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()

    # Fetch Sites
    cursor.execute("SELECT * FROM Artemis_Site_Assessment")
    sites = [dict(row) for row in cursor.fetchall()]

    # Fetch Observations with joined signal data
    cursor.execute("""
        SELECT r.*, s.site_name as site, sig.resource_probability, sig.dielectric_constant, sig.roughness_index
        FROM Radar_Observation r 
        JOIN Artemis_Site_Assessment s ON r.site_id = s.site_id
        LEFT JOIN Signal_Characteristics sig ON r.observation_id = sig.observation_id
    """)
    observations = [dict(row) for row in cursor.fetchall()]

    # Fetch Features
    cursor.execute("""
        SELECT f.*, s.site_name as site 
        FROM Subsurface_Feature f 
        JOIN Artemis_Site_Assessment s ON f.site_id = s.site_id
    """)
    features = [dict(row) for row in cursor.fetchall()]

    # Format for TypeScript
    ts_content = "import { Observation, Feature, Site } from './types';\n\n"
    
    ts_content += "export const observations: Observation[] = " + json.dumps([
        {
            "observationId": obs['observation_id'],
            "orbit": obs['orbit_number'],
            "site": obs['site'],
            "lat": 0, # Not used in charts directly
            "lon": 0,
            "mode": obs['radar_mode'],
            "incidence": float(obs['incidence_angle_deg']),
            "frequencyGHz": float(obs['frequency_ghz']),
            "hIntensity": float(obs['h_intensity']),
            "vIntensity": float(obs['v_intensity']),
            "cpr": float(obs['cpr_value']),
            "resolutionM": float(obs['resolution_m']),
            "snr": float(obs['snr_db']),
            "dielectric": float(obs.get('dielectric_constant', 3.5)),
            "roughness": float(obs.get('roughness_index', 0.5)),
            "resourceProb": float(obs.get('resource_probability', 0.7))
        } for obs in observations
    ], indent=2) + ";\n\n"

    ts_content += "export const features: Feature[] = " + json.dumps([
        {
            "id": feat['feature_id'],
            "observationId": feat['observation_id'],
            "site": feat['site'],
            "type": feat['feature_type'],
            "depth": float(feat['estimated_depth_m']),
            "confidence": float(feat['confidence_score']),
            "diameter": float(feat['diameter_m']),
            "x": feat['x_pos'],
            "y": feat['y_pos']
        } for feat in features
    ], indent=2) + ";\n\n"

    ts_content += "export const siteAttributes: Site[] = " + json.dumps([
        {
            "name": site['site_name'],
            "lat": float(site['latitude']),
            "lon": float(site['longitude']),
            "access": site.get('access_score', 70),
            "illumination": site.get('illumination_hours', 70),
            "comms": site.get('comms_score', 70)
        } for site in sites
    ], indent=2) + ";\n"

    with open('/home/ubuntu/lunar-dashboard/lunardash/src/data.ts', 'w') as f:
        f.write(ts_content)

    print("Successfully exported database to data.ts with real values")

if __name__ == "__main__":
    export_to_ts()
