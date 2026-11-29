// Petit formulaire HTML posé par-dessus le canevas (saisie de texte, choix, liste déroulante).
// Le HTML gère bien mieux que Phaser les claviers mobiles, le copier-coller et l'accessibilité.
// À détruire avec la scène (destroy), sinon il resterait affiché.

export interface DomOption {
  value: string;
  label: string;
}

export type DomField =
  | {
      kind: 'text';
      name: string;
      label: string;
      value?: string;
      placeholder?: string;
      maxLength?: number;
      /** Saisie forcée en majuscules (codes de salle). */
      uppercase?: boolean;
      autocomplete?: string;
    }
  /** Boutons radio côte à côte (ex. 2 / 3 / 4 joueurs). */
  | { kind: 'choice'; name: string; label: string; options: DomOption[]; value: string }
  | { kind: 'select'; name: string; label: string; options: DomOption[]; value: string };

export interface DomFormOptions {
  title: string;
  message?: string;
  fields?: DomField[];
  submitLabel: string;
  /** Sans cancelLabel, pas de bouton d'annulation (ni de fermeture par Échap). */
  cancelLabel?: string;
  onSubmit: (values: Record<string, string>) => void;
  onCancel?: () => void;
}

const STYLE_ID = 'dom-form-style';
const CSS = `
.dom-form-overlay{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;
  padding:16px;box-sizing:border-box;background:rgba(0,0,0,.55);font-family:'Segoe UI',Arial,sans-serif}
.dom-form{width:100%;max-width:420px;max-height:100%;overflow:auto;box-sizing:border-box;padding:20px 22px;
  background:rgba(16,35,58,.97);border:3px solid rgba(255,255,255,.5);color:#fff;border-radius:6px}
.dom-form h2{margin:0 0 12px;text-align:center;color:#ffd15c;font-size:28px}
.dom-form p{margin:0 0 12px;text-align:center;color:#c9d6e4;font-size:17px;line-height:1.35}
.dom-form label{display:block;margin:12px 0 6px;font-size:16px;color:#c9d6e4}
.dom-form input[type=text],.dom-form select{width:100%;box-sizing:border-box;padding:10px 12px;font-size:18px;
  border:2px solid rgba(255,255,255,.4);border-radius:4px;background:#0b1726;color:#fff}
.dom-form input[type=text]:focus,.dom-form select:focus{outline:none;border-color:#ffd15c}
.dom-form .choices{display:flex;gap:8px}
.dom-form .choices label{flex:1;margin:0;text-align:center;padding:10px 0;border:2px solid rgba(255,255,255,.4);
  border-radius:4px;cursor:pointer;font-size:18px;font-weight:bold;color:#fff;background:#1d3a5c}
.dom-form .choices input{position:absolute;opacity:0;pointer-events:none}
.dom-form .choices label:has(input:checked){border-color:#ffd15c;color:#ffd15c}
.dom-form .error{min-height:1.3em;margin:12px 0 0;color:#ff7b7b;text-align:center;font-size:16px}
.dom-form .busy{margin:12px 0 0;color:#ffd15c;text-align:center;font-size:16px}
.dom-form .buttons{display:flex;flex-direction:column;gap:10px;margin-top:14px}
.dom-form button{min-height:48px;font-size:19px;font-weight:bold;color:#fff;background:#1d3a5c;cursor:pointer;
  border:2px solid rgba(255,255,255,.55);border-radius:4px}
.dom-form button:hover:not(:disabled){border-color:#ffd15c}
.dom-form button:disabled{opacity:.45;cursor:default}
`;

function injectStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

export class DomForm {
  private readonly overlay: HTMLDivElement;
  private readonly form: HTMLFormElement;
  private readonly errorLine: HTMLParagraphElement;
  private readonly busyLine: HTMLParagraphElement;
  private destroyed = false;

  constructor(private readonly options: DomFormOptions) {
    injectStyle();
    this.overlay = document.createElement('div');
    this.overlay.className = 'dom-form-overlay';
    // Le clavier sert au formulaire : rien ne doit remonter jusqu'aux touches du jeu (window).
    for (const type of ['keydown', 'keyup'] as const) {
      this.overlay.addEventListener(type, (e) => {
        e.stopPropagation();
        if (type === 'keydown' && e.key === 'Escape' && options.cancelLabel && !this.isBusy) this.cancel();
      });
    }
    // Phaser écoute aussi les relâchements de souris / doigt sur window : sans ce filtre, un clic
    // dans le formulaire déclencherait le bouton Phaser situé dessous.
    for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'touchmove', 'wheel']) {
      this.overlay.addEventListener(type, (e) => e.stopPropagation());
    }

    this.form = document.createElement('form');
    this.form.className = 'dom-form';
    this.form.noValidate = true;
    const title = document.createElement('h2');
    title.textContent = options.title;
    this.form.appendChild(title);
    if (options.message) {
      const p = document.createElement('p');
      p.textContent = options.message;
      this.form.appendChild(p);
    }
    for (const field of options.fields ?? []) this.form.appendChild(this.buildField(field));

    this.busyLine = document.createElement('p');
    this.busyLine.className = 'busy';
    this.busyLine.hidden = true;
    this.errorLine = document.createElement('p');
    this.errorLine.className = 'error';
    this.errorLine.setAttribute('role', 'alert');
    this.form.append(this.busyLine, this.errorLine);

    const buttons = document.createElement('div');
    buttons.className = 'buttons';
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.textContent = options.submitLabel;
    buttons.appendChild(submit);
    if (options.cancelLabel) {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.dataset.role = 'cancel';
      cancel.textContent = options.cancelLabel;
      cancel.addEventListener('click', () => this.cancel());
      buttons.appendChild(cancel);
    }
    this.form.appendChild(buttons);

    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.isBusy) return;
      options.onSubmit(this.values);
    });

    this.overlay.appendChild(this.form);
    document.body.appendChild(this.overlay);
    // Focus sur le premier champ texte vide (sinon le premier champ, sinon le bouton).
    const inputs = [...this.form.querySelectorAll<HTMLInputElement>('input[type=text]')];
    const target = inputs.find((i) => i.value === '') ?? inputs[0] ?? submit;
    target.focus();
  }

  private buildField(field: DomField): HTMLElement {
    const wrap = document.createElement('div');
    const id = `dom-form-${field.name}`;
    const label = document.createElement('label');
    label.textContent = field.label;
    wrap.appendChild(label);

    if (field.kind === 'text') {
      label.htmlFor = id;
      const input = document.createElement('input');
      input.type = 'text';
      input.id = id;
      input.name = field.name;
      input.value = field.value ?? '';
      if (field.placeholder) input.placeholder = field.placeholder;
      if (field.maxLength) input.maxLength = field.maxLength;
      input.setAttribute('autocomplete', field.autocomplete ?? 'off');
      input.spellcheck = false;
      if (field.uppercase) {
        input.autocapitalize = 'characters';
        input.style.textTransform = 'uppercase';
        input.style.letterSpacing = '0.2em';
      }
      wrap.appendChild(input);
    } else if (field.kind === 'choice') {
      const row = document.createElement('div');
      row.className = 'choices';
      row.setAttribute('role', 'radiogroup');
      for (const opt of field.options) {
        const l = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = field.name;
        input.value = opt.value;
        input.checked = opt.value === field.value;
        l.append(input, document.createTextNode(opt.label));
        row.appendChild(l);
      }
      wrap.appendChild(row);
    } else {
      label.htmlFor = id;
      const select = document.createElement('select');
      select.id = id;
      select.name = field.name;
      for (const opt of field.options) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        select.appendChild(o);
      }
      select.value = field.value;
      wrap.appendChild(select);
    }
    return wrap;
  }

  get values(): Record<string, string> {
    const out: Record<string, string> = {};
    new FormData(this.form).forEach((v, k) => {
      out[k] = typeof v === 'string' ? v : '';
    });
    return out;
  }

  private get isBusy(): boolean {
    return !this.busyLine.hidden;
  }

  /** Message d'erreur sous les champs (null pour l'effacer). */
  setError(message: string | null): void {
    this.errorLine.textContent = message ?? '';
  }

  /**
   * Attente (ex. « Connexion au serveur… ») : champs et bouton principal désactivés,
   * l'annulation reste possible. null pour revenir à la saisie.
   */
  setBusy(message: string | null): void {
    const busy = message !== null;
    this.busyLine.hidden = !busy;
    this.busyLine.textContent = message ?? '';
    if (busy) this.setError(null);
    for (const el of this.form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>(
      'input, select, button',
    )) {
      if (el instanceof HTMLButtonElement && el.dataset.role === 'cancel') continue;
      el.disabled = busy;
    }
  }

  private cancel(): void {
    this.options.onCancel?.();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.overlay.remove();
  }
}
