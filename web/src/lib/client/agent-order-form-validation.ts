import {
  clearInlineFieldError,
  inlineFieldErrorClass,
  showInlineFieldError,
} from "./inline-field-error";

type ValidatedField = HTMLInputElement | HTMLSelectElement;

export type AgentOrderFieldError = {
  field: ValidatedField;
  message: string;
};

const requiredMessages: Record<string, string> = {
  productId: "Select a product.",
  quantity: "Quantity is required.",
  releaseDate: "Release date is required.",
  releaseTime: "Release time is required.",
};

export function validateAgentOrderForm(form: HTMLFormElement): AgentOrderFieldError[] {
  const fields = Array.from(
    form.querySelectorAll<ValidatedField>(
      "select[name='productId'], input[name='quantity'], input[name='releaseDate'], input[name='releaseTime']",
    ),
  ).filter((field) => !field.disabled);

  return fields.flatMap((field) => {
    const message = fieldErrorMessage(field);
    return message ? [{ field, message }] : [];
  });
}

function fieldErrorMessage(field: ValidatedField) {
  if (!field.value.trim()) {
    return requiredMessages[field.name] ?? null;
  }

  if (field.name === "quantity") {
    const quantity = Number(field.value);

    if (!Number.isFinite(quantity) || quantity <= 0) {
      return "Quantity must be greater than zero.";
    }
  }

  return null;
}

const initializedFlag = "agentOrderValidationInitialized";

export function initAgentOrderFormValidation(form: HTMLFormElement) {
  if (form.dataset[initializedFlag] === "true") return;
  form.dataset[initializedFlag] = "true";
  form.noValidate = true;

  const clearOnEdit = (event: Event) => {
    const field = event.target;
    if (field instanceof HTMLElement && field.getAttribute("aria-invalid") === "true") {
      clearInlineFieldError(field);
    }
  };
  form.addEventListener("input", clearOnEdit);
  form.addEventListener("change", clearOnEdit);

  form.addEventListener("submit", (event) => {
    clearFieldErrors(form);
    const errors = validateAgentOrderForm(form);

    if (errors.length === 0) return;

    event.preventDefault();
    errors.forEach(showFieldError);

    const firstInvalid = errors[0]!.field;
    const accordion = firstInvalid.closest("details");
    if (accordion) accordion.open = true;
    firstInvalid.scrollIntoView?.({ behavior: "smooth", block: "center" });
    firstInvalid.focus({ preventScroll: true });
  });
}

function showFieldError({ field, message }: AgentOrderFieldError) {
  showInlineFieldError(field, message);
}

function clearFieldErrors(form: HTMLFormElement) {
  form.querySelectorAll("[aria-invalid='true']").forEach(clearInlineFieldError);
  form.querySelectorAll(`.${inlineFieldErrorClass}`).forEach((node) => node.remove());
}
