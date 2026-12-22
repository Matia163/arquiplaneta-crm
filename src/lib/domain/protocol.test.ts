import { describe, expect, it } from "vitest";
import { protocolOf } from "./protocol";

const r = (next_action: string | null, stage_key = "contactado", linkedin_status: string | null = null, extra = {}) =>
  protocolOf({ next_action, stage_key: stage_key as never, linkedin_status, ...extra });

describe("protocolOf", () => {
  it("invitaciones", () => {
    expect(r("Revisar aceptación; al aceptar, APL CONNECT", "solicitud_enviada", null, { is_invite_check: true })).toBe("invitaciones");
    expect(r("Verificar si aceptó la invitación de LinkedIn; al aceptar, APL CONNECT")).toBe("invitaciones");
    expect(r(null, "solicitud_enviada", "invitacion_pendiente")).toBe("invitaciones");
    expect(r("Enviar primer mensaje de presentación cuando acepte la invitación", "solicitud_enviada")).toBe("invitaciones");
  });
  it("validaciones (tienen prioridad)", () => {
    expect(r("Validar situación laboral (#OpenToWork); no enviar mensaje", "solicitud_enviada", "conexion_aceptada")).toBe("validaciones");
    expect(r("Validar perfil y encaje comercial. No es seguimiento")).toBe("validaciones");
    expect(r("Validar posible mensaje enviado a persona equivocada")).toBe("validaciones");
  });
  it("connect", () => {
    expect(r("APL CONNECT · enviar primer mensaje", "sin_etapa", "conexion_aceptada")).toBe("connect");
    expect(r(null, "sin_etapa", "conexion_aceptada")).toBe("connect");
  });
  it("enviado: respuestas por gestionar", () => {
    expect(r("Proponer llamada con 2 horarios en menos de 24 h", "interes", "respondio")).toBe("enviado");
    expect(r("Contestar su consulta", "contactado", "respondio")).toBe("enviado");
    expect(r("Llamada de cierre a las 48 h", "presupuesto")).toBe("enviado");
  });
  it("follow up", () => {
    expect(r("APL FOLLOW UP: seguimiento día 5 hábil (1er seguimiento)", "contactado", "primer_mensaje_enviado")).toBe("follow_up");
    expect(r("Reactivación a 3 meses (pregunta del trimestre)", "respondio_frio")).toBe("follow_up");
    expect(r("Enviar reactivación por WhatsApp si sigue sin respuesta")).toBe("follow_up");
    expect(r("APL FOLLOW UP: 1.er seguimiento (día 5 hábil) si no responde", "contactado", "conexion_aceptada")).toBe("follow_up");
    expect(r("Realizar primer seguimiento por LinkedIn (APL FOLLOW UP) si no responde", "interes")).toBe("follow_up");
    expect(r("Esperar respuesta al primer mensaje; si no responde, enviar seguimiento")).toBe("follow_up");
    expect(r("Retomar en 3 meses: es jefe de obra")).toBe("follow_up");
  });
  it("otras", () => {
    expect(r("Llamar al estudio", "sin_etapa")).toBe("otras");
  });
});
