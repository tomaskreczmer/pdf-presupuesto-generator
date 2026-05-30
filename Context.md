AUTOMATIZACIÓN DE PRESUPUESTOS — RESOLVÉ TUS MULTAS
Objetivo: Automatizar la generación de presupuestos en PDF a partir de los PDFs de
análisis de multas que genera el sistema de la competencia (SinFotoMultas), aplicando el
formato, diseño y cálculos propios de Resolvé Tus Multas.
Flujo esperado:
1. La secretaria sube el PDF de la competencia al SIstema
2. Sistema Extrae los datos relevantes del PDF
3. Genera el presupuesto con el formato de Resolvé Tus Multas
4. Exporta el PDF con el nombre de la patente del cliente

Todo esto sin intervención manual y en menos de 1 minuto.
Datos que hay que extraer del PDF de la competencia:
• Nombre del cliente
• Patente del vehículo
• Jurisdicción/es (PBA, CABA, Entre Ríos, etc.)
• N° de acta de cada multa
• Descripción de cada infracción
• Fecha de cada infracción
• Monto de cada multa
• Subtotal por jurisdicción
• Total general de la deuda
Cálculos que el sistema debe hacer automáticamente:
• Monto al contado: 65% del total de la deuda (honorarios incluidos)
• Monto en cuotas: monto al contado + 20%
• Ahorro en pesos: total deuda menos monto al contado
• Ahorro en porcentaje: siempre 35%
• N° de trámite: correlativo automático
• Fecha: fecha del día automática
• Vigencia: siempre 7 días desde la fecha de emisiónFormato del PDF generado: Se adjunta la plantilla Word con el diseño completo. El
sistema debe respetar exactamente ese diseño incluyendo:
• Foto de Sofía Sola en el header
• Nombre "Resolvé Tus Multas" con tipografía Georgia
• Colores bordó (#7B1C2A) y dorado (#C9A84C)
• Tablas de multas por jurisdicción
• Barra dorada "Lo resolvés por"
• Resumen total en bordó con ahorro destacado
• Bloque de formas de pago (contado vs cuotas)
• Footer con garantía, vigencia y link de WhatsApp
Tiempo de resolución por jurisdicción (se completa automáticamente según la
jurisdicción detectada):
• PBA: 15 días hábiles
• CABA: 7 días hábiles
• Entre Ríos: 48 hs hábiles
• Santa Fe: 48 hs hábiles
• Misiones: 48 hs hábiles
• Corrientes: 48 hs hábiles
• Lomas de Zamora: 48 hs hábiles
• Rosario: 48 hs hábiles
• Córdoba (Caminera): 48 hs hábiles
• Si hay varias jurisdicciones: mostrar el plazo mayor
Nombre del archivo PDF generado:
PATENTE.pdf

Archivos que se le entregan al desarrollador:• Plantilla Word con el diseño completo
(Plantilla_Presupuesto_ResolveTusMultas.docx)
• Ejemplo de PDF de la competencia (para que entienda la estructura de entrada)
• Este brief
Datos fijos que van en todos los presupuestos:
• Abogada: Dra. Sofía Sola
• Estudio: Resolvé Tus Multas
• WhatsApp: wa.link/ResolveTusMultas
• Garantía: devolución del dinero si no se obtiene el resultado esperado
• Vigencia del presupuesto: 7 días
Resultado esperado: La secretaria sube un PDF → en menos de 1 minuto tiene el
presupuesto listo para mandarle al cliente por WhatsApp. Sin intervención
manual, sin errores de cálculo, con el diseño profesional de Resolvé Tus Multas