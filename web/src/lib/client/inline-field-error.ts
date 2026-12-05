export const inlineFieldErrorClass = "field-row__error";

type FieldElement = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

let errorIdCounter = 0;

/** Shows (or replaces) an inline `<small role="alert">` error for a field and marks it invalid. */
export function showInlineFieldError(
  field: FieldElement,
  message: string,
  container: Element | null = field.closest(".field-row") ?? field.parentElement,
) {
  clearInlineFieldError(field);

  errorIdCounter += 1;
  const error = field.ownerDocument.createElement("small");
  error.className = inlineFieldErrorClass;
  error.id = `${field.name || "field"}-error-${errorIdCounter}`;
  error.setAttribute("role", "alert");
  error.textContent = message;

  field.setAttribute("aria-invalid", "true");
  field.setAttribute("aria-describedby", error.id);
  container?.append(error);
}

export function clearInlineFieldError(field: Element) {
  const errorId = field.getAttribute("aria-describedby");
  if (errorId) field.ownerDocument.getElementById(errorId)?.remove();
  field.removeAttribute("aria-invalid");
  field.removeAttribute("aria-describedby");
}
