import test from 'node:test';
import assert from 'node:assert/strict';
import { bundleModule } from './bundle-helper.mjs';

const doctorMod = await bundleModule('src/lib/types/doctor.ts', 'doctor');
const fallbackMod = await bundleModule('src/utils/localPredictorsFallback.ts', 'fallback');
const rendererMod = await bundleModule('src/utils/templateRenderer.ts', 'renderer');
const janMod = await bundleModule('src/data/janAushadhiDatabase.ts', 'janAushadhi');
const scanMod = await bundleModule('src/lib/cnn/scanConfig.ts', 'scanConfig');

const { normalizeSpecialtyId, PREDICTOR_SPECIALTY_MAP } = doctorMod;
const { getLocalPredictionFallback } = fallbackMod;
const { templateRenderer } = rendererMod;
const { JAN_AUSHADHI_DATABASE } = janMod;
const { scanToolsConfig } = scanMod;

test('Unit: normalizeSpecialtyId handles exact IDs, typos, and synonyms', () => {
  assert.equal(normalizeSpecialtyId('ophthalmologist'), 'ophthalmologist');
  assert.equal(normalizeSpecialtyId('Ophthalmologist'), 'ophthalmologist');
  assert.equal(normalizeSpecialtyId('opthomalogist'), 'ophthalmologist');
  assert.equal(normalizeSpecialtyId('Eye Specialist'), 'ophthalmologist');
  assert.equal(normalizeSpecialtyId('Cardiologist'), 'cardiologist');
  assert.equal(normalizeSpecialtyId('Gastroenterologist'), 'hepatologist');
  assert.equal(normalizeSpecialtyId('General Physician'), 'general_physician');
  assert.equal(normalizeSpecialtyId('Endocrinologist'), 'endocrinologist');
  assert.equal(normalizeSpecialtyId('ENT Specialist'), 'ent');
  assert.equal(normalizeSpecialtyId(''), '');
  assert.equal(normalizeSpecialtyId(null), '');
  assert.equal(normalizeSpecialtyId(undefined), '');
  assert.equal(normalizeSpecialtyId('unknown-random-word'), '');
});

test('Unit: all PREDICTOR_SPECIALTY_MAP entries normalize to valid specialties', () => {
  const entries = Object.entries(PREDICTOR_SPECIALTY_MAP);
  assert.ok(entries.length >= 25, `Expected >=25 predictor mappings, got ${entries.length}`);
  for (const [predictorId, specialties] of entries) {
    assert.ok(specialties.length > 0, `${predictorId} has no mapped specialties`);
    for (const sp of specialties) {
      const normalized = normalizeSpecialtyId(sp);
      assert.equal(normalized, sp, `Specialty ${sp} for ${predictorId} did not normalize to itself`);
    }
  }
});

test('Unit: diabetes predictor stratifies Low, Moderate, and High/Critical risk accurately', () => {
  const low = getLocalPredictionFallback('diabetes', { age: 25, fastingBloodSugar: 85, hba1c: 5.1 });
  assert.equal(low.riskLevel, 'Low');
  assert.ok(low.riskScore >= 70 && low.riskScore <= 95, `Low confidence should be 70-95, got ${low.riskScore}`);

  const moderate = getLocalPredictionFallback('diabetes', { age: 42, fastingBloodSugar: 112, hba1c: 6.0 });
  assert.equal(moderate.riskLevel, 'Moderate');
  assert.ok(moderate.riskScore >= 55 && moderate.riskScore <= 75, `Moderate confidence should be 55-75, got ${moderate.riskScore}`);
  assert.equal(moderate.recommendedAction, 'consult_doctor');

  const high = getLocalPredictionFallback('diabetes', {
    age: 58,
    fastingBloodSugar: 220,
    hba1c: 8.6,
    polyuria: true,
    polydipsia: true,
    familyHistory: true,
  });
  assert.equal(high.riskLevel, 'Critical');
  assert.ok(high.riskScore >= 80 && high.riskScore <= 98, `Critical confidence should be 80-98, got ${high.riskScore}`);
  assert.ok(high.flaggedConditions.length > 0);
  assert.equal(high.recommendedAction, 'urgent_care');
});

test('Unit: all 28+ offline predictors execute safely and return valid PredictionFacts', () => {
  const predictorIds = [
    'diabetes', 'heart-attack', 'ecg', 'kidney', 'liver', 'anemia', 'thyroid',
    'cancer', 'phq9', 'gad7', 'hypertension', 'stroke', 'tuberculosis', 'dengue',
    'pcos', 'stopbang', 'vitaminD', 'osteoporosis', 'malaria', 'chikungunya',
    'typhoid', 'jaundice', 'asthma_copd', 'pregnancy_risk', 'malnutrition',
    'diabetic_retinopathy', 'dental_health', 'skin_fungal', 'image_analysis',
  ];

  for (const id of predictorIds) {
    const facts = getLocalPredictionFallback(id, { age: 40 });
    assert.ok(['Low', 'Moderate', 'High', 'Critical'].includes(facts.riskLevel), `${id}: invalid riskLevel ${facts.riskLevel}`);
    assert.equal(typeof facts.riskScore, 'number', `${id}: riskScore must be number`);
    assert.ok(Number.isFinite(facts.riskScore), `${id}: riskScore must be finite`);
    assert.ok(facts.riskScore >= 0 && facts.riskScore <= 100, `${id}: riskScore out of bounds (${facts.riskScore})`);
    assert.ok(Array.isArray(facts.flaggedConditions), `${id}: flaggedConditions must be array`);
    assert.ok(['monitor', 'consult_doctor', 'urgent_care'].includes(facts.recommendedAction), `${id}: invalid recommendedAction`);
  }
});

test('Unit: templateRenderer produces SOS guidance on Critical and deduplicates recommendations', () => {
  const criticalData = templateRenderer({
    riskLevel: 'Critical',
    riskScore: 95,
    flaggedConditions: [
      '⚠ FBS 250 mg/dL — exceeds random glucose diagnostic threshold',
      '⚠ FBS 260 mg/dL — severely elevated glucose',
      '⚠ Hypertension stage 2 detected',
    ],
    recommendedAction: 'urgent_care',
    computedBy: 'local_fallback',
  });
  assert.equal(criticalData.urgency, 'emergency');
  assert.ok(criticalData.sos_guidance && criticalData.sos_guidance.includes('108'));
  assert.ok(criticalData.disclaimer.includes('NOT a clinical diagnosis'));
  const uniqueRecs = new Set(criticalData.recommendations);
  assert.equal(uniqueRecs.size, criticalData.recommendations.length, 'Recommendations must be deduplicated');
});

test('Unit: Jan Aushadhi database integrity and cost-savings invariant', () => {
  assert.ok(JAN_AUSHADHI_DATABASE.length > 50, `Expected >50 medicines, got ${JAN_AUSHADHI_DATABASE.length}`);
  const ids = new Set();
  for (const med of JAN_AUSHADHI_DATABASE) {
    assert.ok(med.id && !ids.has(med.id), `Duplicate or missing medicine ID: ${med.id}`);
    ids.add(med.id);
    assert.ok(med.brandName.trim().length > 0, `${med.id}: empty brandName`);
    assert.ok(med.genericSalt.trim().length > 0, `${med.id}: empty genericSalt`);
    assert.ok(med.brandedPrice > 0, `${med.id}: brandedPrice must be > 0`);
    assert.ok(med.genericPrice > 0, `${med.id}: genericPrice must be > 0`);
    assert.ok(med.genericPrice <= med.brandedPrice, `${med.id}: genericPrice (${med.genericPrice}) > brandedPrice (${med.brandedPrice})`);
  }
});

test('Unit: all 10 CNN scan tools have valid labels, modalities, and calibrated thresholds', () => {
  const tools = Object.values(scanToolsConfig);
  assert.equal(tools.length, 10, `Expected 10 CNN scanners, got ${tools.length}`);
  for (const tool of tools) {
    assert.ok(tool.id && tool.name && tool.inputModality, `Incomplete tool config: ${tool.id}`);
    assert.ok(Array.isArray(tool.labels) && tool.labels.length >= 2, `${tool.id}: needs >=2 classes`);
    assert.ok(tool.calibratedThreshold > 0 && tool.calibratedThreshold < 1, `${tool.id}: invalid threshold`);
  }
});
