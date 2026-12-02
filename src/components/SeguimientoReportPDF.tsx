import React from 'react';
import { Page, Text, View, Document, StyleSheet, Image } from '@react-pdf/renderer';
import { AppSettings } from '../types';
import {
  ACADEMICA_QUESTIONS,
  ConsolidatedStudentFollowupReport,
  DISCIPLINAR_QUESTIONS,
  EMOCIONAL_QUESTIONS,
  formatScaleResponseLabel
} from '../lib/seguimientoUtils';

interface SeguimientoReportPDFProps {
  report: ConsolidatedStudentFollowupReport;
  settings: AppSettings | null;
  cycleName?: string;
}

const noHyphenate = (word: string) => [word];

const styles = StyleSheet.create({
  page: {
    paddingTop: 24,
    paddingBottom: 34,
    paddingHorizontal: 26,
    backgroundColor: '#FFFFFF',
    fontFamily: 'Helvetica',
    fontSize: 8.5,
    color: '#111111'
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1.5,
    borderBottomColor: '#000000',
    paddingBottom: 9,
    marginBottom: 11
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 10
  },
  logo: {
    width: 36,
    height: 36,
    objectFit: 'contain',
    marginRight: 10
  },
  schoolTitle: {
    fontSize: 11.5,
    fontFamily: 'Helvetica-Bold',
    color: '#000000',
    textTransform: 'uppercase'
  },
  schoolSub: {
    fontSize: 7.5,
    color: '#444444',
    marginTop: 1.5
  },
  headerRight: {
    alignItems: 'flex-end'
  },
  docBadge: {
    fontSize: 8.5,
    fontFamily: 'Helvetica-Bold',
    color: '#FFFFFF',
    backgroundColor: '#000000',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 2,
    textTransform: 'uppercase'
  },
  dateLabel: {
    fontSize: 7,
    color: '#444444',
    marginTop: 3
  },
  studentCard: {
    borderWidth: 1,
    borderColor: '#333333',
    backgroundColor: '#F7F7F7',
    borderRadius: 3,
    padding: 9,
    marginBottom: 10
  },
  studentName: {
    fontSize: 11,
    fontFamily: 'Helvetica-Bold',
    color: '#000000',
    textTransform: 'uppercase',
    marginBottom: 3
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 2
  },
  metaText: {
    fontSize: 8,
    color: '#333333'
  },
  metaBold: {
    fontFamily: 'Helvetica-Bold',
    color: '#000000'
  },
  scoresGrid: {
    flexDirection: 'row',
    gap: 7,
    marginBottom: 10
  },
  scoreBox: {
    flex: 0.9,
    borderWidth: 1,
    borderColor: '#777777',
    backgroundColor: '#FFFFFF',
    borderRadius: 3,
    paddingVertical: 7,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center'
  },
  riskBox: {
    flex: 1.5,
    borderWidth: 1.5,
    borderColor: '#000000',
    backgroundColor: '#FFFFFF',
    borderRadius: 3,
    paddingVertical: 7,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center'
  },
  riskBoxHigh: {
    backgroundColor: '#EFEFEF'
  },
  scoreTitle: {
    fontSize: 6.8,
    fontFamily: 'Helvetica-Bold',
    color: '#444444',
    textTransform: 'uppercase',
    marginBottom: 3,
    textAlign: 'center'
  },
  scoreValue: {
    fontSize: 13.5,
    fontFamily: 'Helvetica-Bold',
    color: '#000000',
    textAlign: 'center'
  },
  riskValue: {
    fontSize: 8.8,
    fontFamily: 'Helvetica-Bold',
    color: '#000000',
    textAlign: 'center',
    textTransform: 'uppercase'
  },
  sectionTitle: {
    fontSize: 8.8,
    fontFamily: 'Helvetica-Bold',
    color: '#000000',
    backgroundColor: '#EAEAEA',
    borderTopWidth: 0.75,
    borderTopColor: '#999999',
    borderBottomWidth: 1.25,
    borderBottomColor: '#000000',
    paddingVertical: 4,
    paddingHorizontal: 7,
    textTransform: 'uppercase',
    marginTop: 9,
    marginBottom: 5
  },
  tableBox: {
    borderWidth: 1,
    borderColor: '#666666',
    borderRadius: 3,
    marginBottom: 8
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#F3F3F3',
    borderBottomWidth: 1,
    borderBottomColor: '#333333',
    paddingVertical: 4,
    paddingHorizontal: 7
  },
  tableHeaderCell: {
    fontSize: 7,
    fontFamily: 'Helvetica-Bold',
    color: '#111111',
    textTransform: 'uppercase'
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderBottomWidth: 0.5,
    borderBottomColor: '#D4D4D4',
    paddingVertical: 4,
    paddingHorizontal: 7
  },
  tableRowLast: {
    borderBottomWidth: 0
  },
  boxList: {
    borderWidth: 1,
    borderColor: '#666666',
    borderRadius: 3,
    paddingVertical: 7,
    paddingHorizontal: 8,
    marginBottom: 8,
    backgroundColor: '#FFFFFF'
  },
  strengthGroupRow: {
    marginBottom: 3.5
  },
  strengthGroupRowLast: {
    marginBottom: 0
  },
  strengthText: {
    fontSize: 8,
    lineHeight: 1.4,
    color: '#111111'
  },
  badgeOutline: {
    fontSize: 6.8,
    fontFamily: 'Helvetica-Bold',
    color: '#000000',
    borderWidth: 0.75,
    borderColor: '#333333',
    backgroundColor: '#FFFFFF',
    paddingVertical: 1.5,
    paddingHorizontal: 4,
    borderRadius: 2,
    textTransform: 'uppercase',
    textAlign: 'center'
  },
  badgeSolid: {
    fontSize: 6.8,
    fontFamily: 'Helvetica-Bold',
    color: '#FFFFFF',
    backgroundColor: '#000000',
    paddingVertical: 1.8,
    paddingHorizontal: 4.5,
    borderRadius: 2,
    textTransform: 'uppercase',
    textAlign: 'center'
  },
  reportItem: {
    borderWidth: 1,
    borderColor: '#777777',
    borderRadius: 3,
    padding: 8,
    marginBottom: 6,
    backgroundColor: '#FFFFFF'
  },
  reportHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 0.75,
    borderBottomColor: '#CCCCCC',
    paddingBottom: 4,
    marginBottom: 5,
    gap: 8
  },
  footer: {
    position: 'absolute',
    bottom: 14,
    left: 26,
    right: 26,
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 0.5,
    borderTopColor: '#999999',
    paddingTop: 4,
    fontSize: 6.5,
    color: '#555555'
  }
});

export default function SeguimientoReportPDF({
  report,
  settings,
  cycleName
}: SeguimientoReportPDFProps) {
  let rawLogo = settings?.logoUrl;
  if (report.studentLevel && settings?.levelLogos) {
    const matchedKey = Object.keys(settings.levelLogos).find(
      (k) => k.trim().toLowerCase() === report.studentLevel.trim().toLowerCase()
    );
    if (matchedKey && settings.levelLogos[matchedKey]) {
      rawLogo = settings.levelLogos[matchedKey];
    }
  }

  const proxiedLogo =
    rawLogo && rawLogo.length > 0
      ? rawLogo.startsWith('data:')
        ? rawLogo
        : `/api/proxy/image?url=${encodeURIComponent(rawLogo)}`
      : null;

  const riskLabel =
    report.riskLevel === 'alto'
      ? 'PRIORIDAD ALTA'
      : report.riskLevel === 'medio'
        ? 'SEGUIMIENTO ACTIVO'
        : 'DESEMPEÑO ADECUADO';

  const generatedAt = new Date().toLocaleDateString('es-MX', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  // Group ALL strengths cleanly by area so none are ever clipped or truncated
  const groupedStrengths = (['disciplinar', 'academica', 'emocionalSocial'] as const)
    .map((areaKey) => {
      const items = report.strengths.filter((s) => s.area === areaKey);
      const areaTitle =
        areaKey === 'disciplinar'
          ? 'Disciplinar'
          : areaKey === 'academica'
            ? 'Académica'
            : 'Emocional / Social';
      return { areaKey, areaTitle, items };
    })
    .filter((g) => g.items.length > 0);

  const combinedFlags = [
    ...report.criticalFlags.map((fl) => ({ ...fl, isCritical: true })),
    ...report.moderateFlags.map((fl) => ({ ...fl, isCritical: false }))
  ];

  return (
    <Document>
      <Page size="LETTER" style={styles.page}>
        {/* Encabezado Blanco y Negro */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            {proxiedLogo && <Image src={proxiedLogo} style={styles.logo} />}
            <View>
              <Text style={styles.schoolTitle} hyphenationCallback={noHyphenate}>
                {settings?.schoolName || 'Control Integral Escolar'}
              </Text>
              {settings?.legalName ? (
                <Text style={styles.schoolSub}>{settings.legalName}</Text>
              ) : null}
              <Text style={styles.schoolSub}>
                Control Escolar · Informe de Seguimiento del Desempeño
              </Text>
            </View>
          </View>
          <View style={styles.headerRight}>
            <Text style={styles.docBadge} hyphenationCallback={noHyphenate}>
              Informe Pedagógico
            </Text>
            <Text style={styles.dateLabel}>Emitido: {generatedAt}</Text>
            {cycleName ? <Text style={styles.dateLabel}>Ciclo: {cycleName}</Text> : null}
          </View>
        </View>

        {/* Datos del Alumno */}
        <View style={styles.studentCard}>
          <Text style={styles.studentName} hyphenationCallback={noHyphenate}>
            {report.studentName}
          </Text>
          <View style={styles.metaRow}>
            <Text style={styles.metaText}>
              <Text style={styles.metaBold}>Nivel / Grupo: </Text>
              {report.studentLevel} · {report.studentGrade} {report.studentGroup || ''}
            </Text>
            {report.studentMatricula ? (
              <Text style={styles.metaText}>
                <Text style={styles.metaBold}>Matrícula: </Text>
                {report.studentMatricula}
              </Text>
            ) : null}
            <Text style={styles.metaText}>
              <Text style={styles.metaBold}>Reportes Analizados: </Text>
              {report.totalReports} ({report.distinctSubjectsCount} materia(s))
            </Text>
          </View>
          {(report.studentObj?.parentEmail || report.studentObj?.phone) && (
            <View style={styles.metaRow}>
              {report.studentObj?.parentEmail ? (
                <Text style={styles.metaText}>
                  <Text style={styles.metaBold}>Correo Familia: </Text>
                  {report.studentObj.parentEmail}
                </Text>
              ) : null}
              {report.studentObj?.phone ? (
                <Text style={styles.metaText}>
                  <Text style={styles.metaBold}>Teléfono: </Text>
                  {report.studentObj.phone}
                </Text>
              ) : null}
            </View>
          )}
        </View>

        {/* Indicadores por Área (Monocromático) */}
        <View style={styles.scoresGrid}>
          <View style={styles.scoreBox}>
            <Text style={styles.scoreTitle}>Disciplinar</Text>
            <Text style={styles.scoreValue}>{report.disciplinarScore}%</Text>
          </View>
          <View style={styles.scoreBox}>
            <Text style={styles.scoreTitle}>Académica</Text>
            <Text style={styles.scoreValue}>{report.academicaScore}%</Text>
          </View>
          <View style={styles.scoreBox}>
            <Text style={styles.scoreTitle}>Emocional / Social</Text>
            <Text style={styles.scoreValue}>{report.emocionalScore}%</Text>
          </View>
          <View
            style={[
              styles.riskBox,
              report.riskLevel === 'alto' ? styles.riskBoxHigh : {}
            ]}
          >
            <Text style={styles.scoreTitle}>Estado General</Text>
            <Text style={styles.riskValue} hyphenationCallback={noHyphenate}>
              {riskLabel}
            </Text>
          </View>
        </View>

        {/* Focos de Atención en Tabla Compacta */}
        {combinedFlags.length > 0 && (
          <View>
            <Text style={styles.sectionTitle} minPresenceAhead={40} hyphenationCallback={noHyphenate}>
              Focos de Atención Detectados ({combinedFlags.length})
            </Text>
            <View style={styles.tableBox}>
              <View style={styles.tableHeader}>
                <Text style={[styles.tableHeaderCell, { width: '20%' }]}>Área</Text>
                <Text style={[styles.tableHeaderCell, { width: '48%' }]}>Indicador</Text>
                <Text style={[styles.tableHeaderCell, { width: '18%' }]}>Respuesta</Text>
                <Text style={[styles.tableHeaderCell, { width: '14%', textAlign: 'right' }]}>
                  Prioridad
                </Text>
              </View>
              {combinedFlags.map((fl, idx) => (
                <View
                  key={`flag-${fl.questionKey}`}
                  wrap={false}
                  style={[
                    styles.tableRow,
                    idx === combinedFlags.length - 1 ? styles.tableRowLast : {}
                  ]}
                >
                  <Text
                    style={{ width: '20%', fontSize: 7.8, fontFamily: 'Helvetica-Bold', color: '#222222', paddingRight: 6 }}
                    hyphenationCallback={noHyphenate}
                  >
                    {fl.areaLabel.replace('Área ', '')}
                  </Text>
                  <Text
                    style={{ width: '48%', fontSize: 8, color: '#111111', paddingRight: 6, lineHeight: 1.3 }}
                    hyphenationCallback={noHyphenate}
                  >
                    {fl.questionLabel}
                  </Text>
                  <Text
                    style={{ width: '18%', fontSize: 7.8, fontFamily: 'Helvetica-Bold', color: '#111111', paddingRight: 4 }}
                    hyphenationCallback={noHyphenate}
                  >
                    {formatScaleResponseLabel(fl.rawValue)}
                  </Text>
                  <View style={{ width: '14%', alignItems: 'flex-end' }}>
                    <Text
                      style={fl.isCritical ? styles.badgeSolid : styles.badgeOutline}
                      hyphenationCallback={noHyphenate}
                    >
                      {fl.isCritical ? 'Alta' : 'Media'}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Fortalezas Consistentes (Completas, Agrupadas por Área y sin cortes) */}
        {groupedStrengths.length > 0 && (
          <View>
            <Text style={styles.sectionTitle} minPresenceAhead={40} hyphenationCallback={noHyphenate}>
              Fortalezas Consistentes ({report.strengths.length})
            </Text>
            <View style={styles.boxList}>
              {groupedStrengths.map((grp, idx) => (
                <View
                  key={grp.areaKey}
                  wrap={false}
                  style={[
                    styles.strengthGroupRow,
                    idx === groupedStrengths.length - 1 ? styles.strengthGroupRowLast : {}
                  ]}
                >
                  <Text style={styles.strengthText} hyphenationCallback={noHyphenate}>
                    <Text style={{ fontFamily: 'Helvetica-Bold', color: '#000000' }}>
                      {grp.areaTitle}:{' '}
                    </Text>
                    {grp.items.map((s) => s.label).join(' · ')}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Plan de Acción y Consejos Directos en Tabla */}
        <View>
          <Text style={styles.sectionTitle} minPresenceAhead={40} hyphenationCallback={noHyphenate}>
            Plan de Acción Directo ({report.advice.length})
          </Text>
          <View style={styles.tableBox}>
            <View style={styles.tableHeader}>
              <Text style={[styles.tableHeaderCell, { width: '5%', textAlign: 'center' }]}>#</Text>
              <Text style={[styles.tableHeaderCell, { width: '59%' }]}>Acción Recomendada</Text>
              <Text style={[styles.tableHeaderCell, { width: '21%' }]}>Responsable</Text>
              <Text style={[styles.tableHeaderCell, { width: '15%', textAlign: 'right' }]}>
                Prioridad
              </Text>
            </View>
            {report.advice.map((adv, idx) => (
              <View
                key={adv.id}
                wrap={false}
                style={[
                  styles.tableRow,
                  idx === report.advice.length - 1 ? styles.tableRowLast : {}
                ]}
              >
                <Text
                  style={{ width: '5%', fontSize: 7.8, fontFamily: 'Helvetica-Bold', color: '#444444', textAlign: 'center' }}
                >
                  {idx + 1}
                </Text>
                <View style={{ width: '59%', paddingRight: 8 }}>
                  <Text
                    style={{ fontSize: 8.2, fontFamily: 'Helvetica-Bold', color: '#000000', marginBottom: 1.5 }}
                    hyphenationCallback={noHyphenate}
                  >
                    {adv.title}
                  </Text>
                  <Text
                    style={{ fontSize: 7.8, color: '#222222', lineHeight: 1.35 }}
                    hyphenationCallback={noHyphenate}
                  >
                    {adv.description}
                  </Text>
                </View>
                <Text
                  style={{ width: '21%', fontSize: 7.5, fontFamily: 'Helvetica-Bold', color: '#222222', paddingRight: 4 }}
                  hyphenationCallback={noHyphenate}
                >
                  {adv.actor}
                </Text>
                <View style={{ width: '15%', alignItems: 'flex-end' }}>
                  <Text
                    style={adv.priority === 'urgente' ? styles.badgeSolid : styles.badgeOutline}
                    hyphenationCallback={noHyphenate}
                  >
                    {adv.priority}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* Detalle de Reportes Docentes */}
        <Text style={styles.sectionTitle} minPresenceAhead={40} hyphenationCallback={noHyphenate}>
          Desglose de Reportes Docentes ({report.totalReports})
        </Text>
        {report.teacherBreakdown.map(({ followup, metrics }) => {
          const allItemQuestions = [
            ...DISCIPLINAR_QUESTIONS.map((q) => ({
              ...q,
              val: (followup.disciplinar as any)[q.key]
            })),
            ...ACADEMICA_QUESTIONS.map((q) => ({
              ...q,
              val: (followup.academica as any)[q.key]
            })),
            ...EMOCIONAL_QUESTIONS.map((q) => ({
              ...q,
              val: (followup.emocionalSocial as any)[q.key]
            }))
          ];
          const alertAnswers = allItemQuestions.filter(
            (x) =>
              (x.polarity === 'positive' && x.val <= 2) ||
              (x.polarity === 'alert' && x.val >= 2)
          );

          return (
            <View key={followup.id} style={styles.reportItem} wrap={false}>
              <View style={styles.reportHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 8.5, color: '#000000' }}>
                    {followup.subjectName} — Docente: {followup.teacherName}
                  </Text>
                  <Text style={{ fontSize: 7, color: '#444444', marginTop: 1 }}>
                    Fecha: {followup.date} · {followup.teacherEmail}
                  </Text>
                </View>
                <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 7.8, color: '#000000' }}>
                  Disc {metrics.disciplinarScore}% | Acad {metrics.academicaScore}% | Emoc{' '}
                  {metrics.emocionalScore}%
                </Text>
              </View>

              <Text style={{ fontSize: 7.8, color: '#111111', marginBottom: 2, lineHeight: 1.3 }}>
                <Text style={styles.metaBold}>Situación Disciplinar: </Text>
                {followup.disciplinar.situacionDisciplinar}
                {followup.disciplinar.descripcionSituacion
                  ? ` — "${followup.disciplinar.descripcionSituacion}"`
                  : ''}
              </Text>
              <Text style={{ fontSize: 7.8, color: '#111111', marginBottom: 2, lineHeight: 1.3 }}>
                <Text style={styles.metaBold}>Atención por Tutoría: </Text>
                {followup.emocionalSocial.requiereTutoria}
              </Text>
              {followup.academica.observaciones ? (
                <Text style={{ fontSize: 7.8, color: '#111111', marginBottom: 2, lineHeight: 1.3 }}>
                  <Text style={styles.metaBold}>Obs. Académicas: </Text>
                  {followup.academica.observaciones}
                </Text>
              ) : null}
              {followup.emocionalSocial.observaciones ? (
                <Text style={{ fontSize: 7.8, color: '#111111', marginBottom: 2, lineHeight: 1.3 }}>
                  <Text style={styles.metaBold}>Obs. Emocionales: </Text>
                  {followup.emocionalSocial.observaciones}
                </Text>
              ) : null}
              {alertAnswers.length > 0 && (
                <Text
                  style={{ fontSize: 7.4, color: '#333333', marginTop: 2, lineHeight: 1.3 }}
                  hyphenationCallback={noHyphenate}
                >
                  <Text style={styles.metaBold}>Indicadores en nivel bajo/medio/alerta: </Text>
                  {alertAnswers.map((a) => `${a.label} (${a.val})`).join(' · ')}
                </Text>
              )}
            </View>
          );
        })}

        <View style={styles.footer} fixed>
          <Text>Documento confidencial de uso interno institucional y seguimiento formativo.</Text>
          <Text
            render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`}
          />
        </View>
      </Page>
    </Document>
  );
}
