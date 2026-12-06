import {
  getFormAlertDialogTriggerButton,
  setFormSubmittingState,
} from "./form-submission-state";

const OPEN_BODY_CLASS = "alert-dialog-is-open";
const pendingAlertDialogTriggers = new WeakMap<HTMLElement, HTMLButtonElement>();
const pendingConfirmations = new WeakMap<HTMLElement, (confirmed: boolean) => void>();
let activeConfirmation: HTMLElement | null = null;
let confirmationId = 0;

function getDialogId(dialog: HTMLElement) {
  return dialog.dataset.alertDialog ?? dialog.id;
}

function portalAlertDialogToBody(dialog: HTMLElement) {
  const existing = document.getElementById(dialog.id);
  if (existing && existing !== dialog) {
    existing.remove();
  }

  if (dialog.parentElement !== document.body) {
    document.body.appendChild(dialog);
  }
}

function openAlertDialog(dialog: HTMLElement, trigger: HTMLElement) {
  const panel = dialog.querySelector<HTMLElement>("[data-alert-dialog-panel]");
  if (!panel) {
    return;
  }

  const dashboardWindow = window as Window & {
    alertDialogPreviousFocus?: HTMLElement | null;
  };

  dashboardWindow.alertDialogPreviousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const formId = trigger.dataset.alertDialogForm;
  if (formId) {
    dialog.dataset.alertDialogPendingForm = formId;
  } else {
    delete dialog.dataset.alertDialogPendingForm;
  }

  if (trigger instanceof HTMLButtonElement) {
    pendingAlertDialogTriggers.set(dialog, trigger);
  } else {
    pendingAlertDialogTriggers.delete(dialog);
  }

  portalAlertDialogToBody(dialog);
  dialog.classList.add("alert-dialog--open");
  dialog.setAttribute("aria-hidden", "false");
  document.body.classList.add(OPEN_BODY_CLASS);

  const cancelButton = dialog.querySelector<HTMLElement>("[data-alert-dialog-cancel]");
  const confirmButton = dialog.querySelector<HTMLElement>("[data-alert-dialog-confirm]");
  const initialFocus =
    dialog.dataset.alertDialogVariant === "danger"
      ? cancelButton ?? panel
      : confirmButton ?? cancelButton ?? panel;
  initialFocus?.focus();
}

function closeAlertDialog(dialog: HTMLElement, confirmed = false) {
  if (!dialog.classList.contains("alert-dialog--open")) return;

  const dashboardWindow = window as Window & {
    alertDialogPreviousFocus?: HTMLElement | null;
  };

  dialog.classList.remove("alert-dialog--open");
  dialog.setAttribute("aria-hidden", "true");
  delete dialog.dataset.alertDialogPendingForm;
  pendingAlertDialogTriggers.delete(dialog);
  document.body.classList.remove(OPEN_BODY_CLASS);
  dashboardWindow.alertDialogPreviousFocus?.focus();
  dashboardWindow.alertDialogPreviousFocus = null;
  const resolve = pendingConfirmations.get(dialog);
  pendingConfirmations.delete(dialog);
  resolve?.(confirmed);
}

function closeOpenAlertDialogs() {
  document
    .querySelectorAll<HTMLElement>(".alert-dialog.alert-dialog--open")
    .forEach((dialog) => {
      closeAlertDialog(dialog);
    });
}

function getHiddenFormSubmitButton(form: HTMLFormElement) {
  return form.querySelector<HTMLButtonElement>(
    'button[type="submit"]:not([data-alert-dialog-form])',
  );
}

function submitPendingAlertDialogForm(dialog: HTMLElement) {
  const formId = dialog.dataset.alertDialogPendingForm;
  if (!formId) {
    return false;
  }

  const form = document.getElementById(formId);
  if (!(form instanceof HTMLFormElement)) {
    return false;
  }

  const trigger =
    pendingAlertDialogTriggers.get(dialog) ??
    getFormAlertDialogTriggerButton(form);
  const hiddenSubmitButton = getHiddenFormSubmitButton(form);

  if (hiddenSubmitButton) {
    form.requestSubmit(hiddenSubmitButton);
  } else {
    form.requestSubmit();
  }

  if (form.dataset.isSubmitting !== "true") {
    setFormSubmittingState(form, trigger);
  }

  pendingAlertDialogTriggers.delete(dialog);
  return true;
}

function bindAlertDialog(dialog: HTMLElement) {
  if (dialog.dataset.alertDialogInitialized === "true") {
    return;
  }

  dialog.dataset.alertDialogInitialized = "true";
  portalAlertDialogToBody(dialog);

  const dialogId = getDialogId(dialog);
  if (!dialogId) {
    return;
  }

  dialog.querySelectorAll<HTMLElement>("[data-alert-dialog-close]").forEach((button) => {
    button.addEventListener("click", () => {
      closeAlertDialog(dialog);
    });
  });

  dialog.querySelector<HTMLElement>("[data-alert-dialog-cancel]")?.addEventListener("click", () => {
    closeAlertDialog(dialog);
  });

  dialog.querySelector<HTMLElement>("[data-alert-dialog-confirm]")?.addEventListener("click", () => {
    submitPendingAlertDialogForm(dialog);
    closeAlertDialog(dialog, true);
  });
}

type DashboardConfirmationOptions = {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
};

/** Show a dashboard-styled confirmation for actions with dynamic messages. */
export function confirmDashboardAction(options: DashboardConfirmationOptions): Promise<boolean> {
  if (activeConfirmation?.isConnected) {
    return Promise.resolve(false);
  }

  const id = `dashboard-confirmation-${++confirmationId}`;
  const dialog = document.createElement("div");
  dialog.id = id;
  dialog.className = "alert-dialog";
  dialog.setAttribute("role", "alertdialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-hidden", "true");
  dialog.setAttribute("aria-labelledby", `${id}-title`);
  dialog.setAttribute("aria-describedby", `${id}-description`);
  dialog.dataset.alertDialog = id;
  dialog.innerHTML = `
    <div class="alert-dialog__backdrop" data-alert-dialog-close></div>
    <section class="alert-dialog__panel" tabindex="-1" data-alert-dialog-panel>
      <div class="alert-dialog__content">
        <h2 class="alert-dialog__title"></h2>
        <p class="alert-dialog__description"></p>
      </div>
      <footer class="alert-dialog__actions">
        <button type="button" class="alert-dialog__button alert-dialog__button--secondary" data-alert-dialog-cancel></button>
        <button type="button" class="alert-dialog__button alert-dialog__button--primary" data-alert-dialog-confirm></button>
      </footer>
    </section>`;

  const title = dialog.querySelector<HTMLElement>(".alert-dialog__title")!;
  title.id = `${id}-title`;
  title.textContent = options.title;
  const description = dialog.querySelector<HTMLElement>(".alert-dialog__description")!;
  description.id = `${id}-description`;
  description.textContent = options.message;
  description.style.whiteSpace = "pre-line";
  const cancel = dialog.querySelector<HTMLButtonElement>("[data-alert-dialog-cancel]")!;
  const confirm = dialog.querySelector<HTMLButtonElement>("[data-alert-dialog-confirm]")!;
  cancel.textContent = options.cancelLabel ?? "Cancel";
  confirm.textContent = options.confirmLabel ?? "Confirm";

  activeConfirmation = dialog;
  document.body.appendChild(dialog);
  bindAlertDialog(dialog);

  return new Promise((resolve) => {
    const onBeforeSwap = () => closeAlertDialog(dialog);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeAlertDialog(dialog);
      } else if (event.key === "Tab") {
        if (event.shiftKey && document.activeElement === cancel) {
          event.preventDefault();
          confirm.focus();
        } else if (!event.shiftKey && document.activeElement === confirm) {
          event.preventDefault();
          cancel.focus();
        }
      }
    };
    pendingConfirmations.set(dialog, (confirmed) => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("astro:before-swap", onBeforeSwap);
      dialog.remove();
      if (activeConfirmation === dialog) activeConfirmation = null;
      resolve(confirmed);
    });
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("astro:before-swap", onBeforeSwap);
    openAlertDialog(dialog, dialog);
  });
}

export function openAlertDialogFromTrigger(trigger: HTMLElement) {
  const dialogId = trigger.dataset.openAlertDialog;
  if (!dialogId) {
    return false;
  }

  if (
    trigger instanceof HTMLButtonElement &&
    trigger.disabled
  ) {
    return false;
  }

  if (trigger.getAttribute("aria-disabled") === "true") {
    return false;
  }

  const dialog = document.getElementById(dialogId);
  if (!(dialog instanceof HTMLElement) || !dialog.matches("[data-alert-dialog]")) {
    return false;
  }

  bindAlertDialog(dialog);
  openAlertDialog(dialog, trigger);
  return true;
}

export function initDashboardAlertDialogs() {
  const dashboardWindow = window as Window & {
    dashboardAlertDialogsInitialized?: boolean;
  };

  document.querySelectorAll<HTMLElement>("[data-alert-dialog]").forEach(bindAlertDialog);

  if (dashboardWindow.dashboardAlertDialogsInitialized) {
    return;
  }

  dashboardWindow.dashboardAlertDialogsInitialized = true;

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const openTrigger = target.closest<HTMLElement>("[data-open-alert-dialog]");
    if (!openTrigger) {
      return;
    }

    event.preventDefault();
    openAlertDialogFromTrigger(openTrigger);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !document.querySelector(".alert-dialog.alert-dialog--open")) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
    closeOpenAlertDialogs();
  }, true);
}
