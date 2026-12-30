// Words that send a question to a professional instead of the search. Candidates came from
// experiments/assistant/find_medical_words.py (words close in meaning to a few medical seeds) and were then
// read by hand: words with an everyday or training meaning ("muscle", "sore", "fatigue") were taken out.
export const MEDICAL_WORDS = new Set((
  "abdominal acute addiction afflicted ailment ailments alcoholism allergic allergies alzheimer amphetamines amputated analgesics anemia anesthesia " +
  "anesthetic aneurysm anorexia antibiotic antibiotics antidepressant antidepressants antihistamine antipsychotic antiretroviral antiviral anxiety " +
  "appendicitis appendix arrhythmia arthritic arthritis arthroscopic aspirin asthma atrophy autism autoimmune bacteria bacterial bandaged barbiturates " +
  "bipolar bleeding blisters bloating breastfeeding bronchitis bruise bruised bruises bulging bulimia bursitis cancer cancers cardiac cardiovascular " +
  "cartilage celebrex chemo chemotherapy childbirth chiropractor cholera chronic cipro clinic colorectal complication complications concussed concussion " +
  "concussions congestive conjunctivitis constipation contusion convulsions copd cortisone coughing cramping cramps creatinine crohn cruciate " +
  "debilitating deformity degenerative dehydration dementia dengue depressant depression diabetes diabetic diabetics diagnosed diagnoses diagnosing " +
  "diagnosis dialysis diarrhea diarrhoea disability disabled disease diseases dislocated dislocating dislocation disorder disorders disorientation " +
  "dizziness dizzy drowsiness dysentery dysfunction ebola edema emphysema encephalitis endometriosis epidemic epilepsy estrogen excruciating fainting " +
  "fasting fetal fetus fever fevers fibroid fibromyalgia fibrosis flu fracture fractured fractures fracturing frostbite gangrene gash gastroenteritis " +
  "gastrointestinal glaucoma gout hallucinations hangover headache headaches heartbeat heartburn hemophilia hemorrhaging hepatitis hernia hernias " +
  "herniated herpes hiv hodgkin hospital hospitalization hospitalized hypertension hypothermia ibuprofen ill illness illnesses impotence incurable " +
  "indigestion infected infection infections infectious infertility inflamed inflammation influenza ingested inhaler injectable injections injured " +
  "injuries injury inoculations insomnia insulin intestinal intravenous irradiation jaundice labrum lacerated laceration lacerations laryngitis laxative " +
  "laxatives leprosy leukemia ligament ligaments lightheaded limped limping lupus malaria malnutrition measles medial medical medication medications " +
  "medicines melanoma mellitus meningitis meniscus menstrual metatarsal methadone migraine migraines miscarriage miscarriages morphine narcolepsy nausea " +
  "nervosa neurological nonprescription numbness operated operation opioids osteoarthritis osteoporosis outbreak outbreaks outpatient ovarian overdose " +
  "overdoses oxycontin pacemaker pain painkiller painkillers pains palpitations pancreas pancreatic paralysis parkinson parkinsons pediatric penicillin " +
  "physio physiotherapist physiotherapy pill pills placebo placebos pneumonia polio postoperative postpartum pregnancies pregnancy pregnant prescribe " +
  "prescribed prescribing prescription prescriptions prostate prozac psoriasis psychiatric psychotic pulmonary punctured purge purging radiotherapy rash " +
  "rashes reconstructive rehabbing reinjured relapse respiratory rheumatic rheumatoid ritalin rotator rupture ruptured rupturing sars schizophrenia " +
  "sciatica sclerosis scoliosis sedative sedatives seizures sepsis shock sick sickness spasm spasms spleen sprain sprained spraining sprains starvation " +
  "starve starving statin statins stent steroid steroids stitches strained stroke suffered sufferer sufferers suffering surgeons surgeries surgery " +
  "surgical surgically swelling swollen symptom symptoms syndrome syphilis tamiflu tamoxifen tendinitis tendon tendonitis tendons therapeutic therapies " +
  "therapy thyroid tingling tore torn tranquilizers transfusion transfusions transplant transplantation transplants trauma traumatic treatment treatments " +
  "tremors tuberculosis tumor tumors twitching typhoid ulcers unconscious unwell vaccinations vaccine vaccines valium vertebra vertebrae vertigo viagra " +
  "vicodin viral virus viruses vomiting warfarin wheezing whiplash wound xanax zoloft "
).trim().split(" "));
