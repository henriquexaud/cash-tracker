import { Select } from "./Select";
import {
  cloneElement, createContext, isValidElement, useContext, useId, useState,
  type FormEvent, type KeyboardEvent, type ReactElement, type ReactNode,
} from "react";
import {
  accountBalanceOn,
  balanceUpdate,
  formatMoney,
  parseMoney,
  today,
  typedDateError,
  validateGoal,
  validateMovement,
} from "../domain/finance";
import type {
  Account,
  AppData,
  BudgetItem,
  BudgetKind,
  Frequency,
  Goal,
  Movement,
  MovementKind,
  Salary,
} from "../domain/types";
import { Modal } from "./Modal";
import { useSaving } from "./Saving";

export const moneyText = (value: number) => formatMoney(value).replace(/R\$\s*/, "");
export const parsedAmount = (value: string) => {
  if (!value.trim()) return null;
  const parsed = parseMoney(value);
  return typeof parsed === "number" && Number.isSafeInteger(parsed)
    ? parsed
    : null;
};
const newId = () => crypto.randomUUID();
const movementLabels: Record<MovementKind, string> = {
  contribution: "Aporte",
  withdrawal: "Retirada",
  return: "Rendimento",
  opening: "Saldo inicial",
};

interface ValidationError {
  message: string;
  fieldId?: string;
}
const ValidationContext = createContext<{ error: ValidationError | null; errorId: string } | null>(null);

export function useFormError(id: string) {
  const [error, setError] = useState<ValidationError | null>(null);
  const showError = (message: string, field?: string) => {
    setError({ message, fieldId: field ? `${id}-${field}` : undefined });
    requestAnimationFrame(() => {
      const target = document.getElementById(`${id}-${field ?? "error"}`);
      target?.closest("details")?.setAttribute("open", "");
      target?.focus();
    });
  };
  const clearError = (fieldId: string) => {
    setError(current => !current?.fieldId || current.fieldId === fieldId ? null : current);
  };
  return [error, showError, clearError] as const;
}

export function EntryForm({ children, id, error, clearError, onSubmit }: {
  children: ReactNode;
  id: string;
  error: ValidationError | null;
  clearError: (fieldId: string) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const saving = useSaving();
  // "Next" on the keyboard moves to the required field still empty; without one, Enter saves as usual.
  const advance = (event: KeyboardEvent<HTMLFormElement>) => {
    const field = event.target as HTMLElement;
    if (event.key !== "Enter" || field.getAttribute("enterkeyhint") !== "next") return;
    const required = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>("input[required]"));
    const next = required
      .slice(required.indexOf(field as HTMLInputElement) + 1)
      .find((input) => !input.value.trim() && !input.closest("details:not([open])"));
    if (!next) return;
    event.preventDefault();
    next.focus();
  };
  return (
    <ValidationContext.Provider value={{ error, errorId: `${id}-error` }}>
      <form onSubmit={onSubmit} noValidate onKeyDown={advance} onChange={event => clearError((event.target as HTMLElement).id)}>
        <fieldset className="form-fields" disabled={saving}>{children}</fieldset>
      </form>
    </ValidationContext.Provider>
  );
}

export function FormActions({
  onClose,
  label = "Salvar",
  disabled = false,
}: {
  onClose: () => void;
  label?: string;
  disabled?: boolean;
}) {
  const saving = useSaving();
  return (
    <div className="modal-footer">
      <button type="button" className="button secondary" disabled={saving} onClick={onClose}>
        Cancelar
      </button>
      <button
        type="submit"
        className="button primary"
        disabled={disabled || saving}
      >
        {saving ? "Salvando…" : label}
      </button>
    </div>
  );
}

export function FormError({ error, id }: { error: ValidationError | null; id: string }) {
  return error ? (
    <p className="form-error" role="alert" id={id} tabIndex={-1}>
      {error.message}
    </p>
  ) : null;
}

export function Field({
  label,
  children,
  hint,
  id,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  id: string;
}) {
  const validation = useContext(ValidationContext);
  const invalid = validation?.error?.fieldId === id;
  const describedBy = [hint ? `${id}-hint` : null, invalid ? validation?.errorId : null].filter(Boolean).join(" ") || undefined;
  const input = isValidElement(children)
    ? cloneElement(children as ReactElement<{ "aria-invalid"?: boolean; "aria-describedby"?: string }>, {
        "aria-invalid": invalid || undefined,
        "aria-describedby": describedBy,
      })
    : children;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {input}
      {hint && (
        <p id={`${id}-hint`} className="form-hint">
          {hint}
        </p>
      )}
    </div>
  );
}

export function MoneyField({
  label,
  value,
  onChange,
  id,
  hint,
  autoFocus = false,
  allowNegative = false,
  name = "amount",
  enterKeyHint = "next",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  id: string;
  hint?: string;
  autoFocus?: boolean;
  allowNegative?: boolean;
  name?: string;
  enterKeyHint?: "next" | "done";
}) {
  return (
    <Field label={label} id={id} hint={hint}>
      <input
        className="input money-input"
        id={id}
        name={name}
        type="text"
        inputMode={allowNegative ? "text" : "decimal"}
        enterKeyHint={enterKeyHint}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        required
        placeholder="0,00"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={(event) => {
          const amount = parsedAmount(event.currentTarget.value);
          if (amount !== null) {
            const formatted = moneyText(amount);
            if (formatted !== value) onChange(formatted);
          }
        }}
        aria-describedby={hint ? `${id}-hint` : undefined}
        data-autofocus={autoFocus ? "" : undefined}
      />
    </Field>
  );
}

export function SalaryForm({
  month,
  salary,
  initialAmount,
  onSave,
  onClose,
}: {
  month: string;
  salary?: Salary;
  initialAmount?: number;
  onSave: (salary: Salary) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [amount, setAmount] = useState(() => {
    const value = salary?.amount ?? initialAmount;
    return value === undefined ? "" : moneyText(value);
  });
  const [error, setError, clearError] = useFormError(id);
  const monthLabel = /^\d{4}-\d{2}$/.test(month)
    ? new Intl.DateTimeFormat("pt-BR", {
        month: "long",
        year: "numeric",
      }).format(new Date(`${month}-15T12:00:00`))
    : month;

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = parsedAmount(amount);
    if (value === null || value < 0)
      return setError(
        "Informe um salário maior ou igual a zero, com até duas casas decimais.",
        "amount",
      );
    onSave({ id: salary?.id ?? newId(), month, amount: value });
  }

  return (
    <Modal
      title={salary ? "Editar salário" : "Registrar salário"}
      description={monthLabel}
      onClose={onClose}
    >
      <EntryForm id={id} error={error} clearError={clearError} onSubmit={submit}>
        <div className="form-grid">
          <MoneyField
            id={`${id}-amount`}
            label="Valor recebido (R$)"
            enterKeyHint="done"
            value={amount}
            onChange={setAmount}
            autoFocus
            hint="Registre o valor líquido recebido neste mês."
          />
        </div>
        <FormError error={error} id={`${id}-error`} />
        <FormActions onClose={onClose} label="Salvar salário" />
      </EntryForm>
    </Modal>
  );
}

export function BudgetItemForm({
  item,
  onSave,
  onClose,
}: {
  item?: BudgetItem;
  onSave: (item: BudgetItem) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(item?.name ?? "");
  const [kind, setKind] = useState<BudgetKind>(item?.kind ?? "fixed");
  const [frequency, setFrequency] = useState<Frequency>(
    item?.frequency ?? "monthly",
  );
  const [amount, setAmount] = useState(item ? moneyText(item.unitAmount) : "");
  const [factor, setFactor] = useState(String(item?.factor ?? 1));
  const [error, setError, clearError] = useFormError(id);
  const unitAmount = parsedAmount(amount);
  const numericFactor = /^\d+$/.test(factor.trim()) ? Number(factor) : NaN;
  const monthlyAmount =
    unitAmount !== null &&
    unitAmount >= 0 &&
    Number.isSafeInteger(numericFactor) &&
    numericFactor > 0
      ? unitAmount * numericFactor
      : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError("Dê um nome ao gasto.", "name");
    if (unitAmount === null || unitAmount < 0)
      return setError(
        "Informe um valor válido, maior ou igual a zero.",
        "amount",
      );
    if (
      !factor.trim() ||
      !Number.isSafeInteger(numericFactor) ||
      numericFactor <= 0 ||
      monthlyAmount === null ||
      !Number.isSafeInteger(monthlyAmount)
    ) {
      return setError(
        "Informe uma quantidade inteira maior que zero, que resulte em um total válido.",
        "factor",
      );
    }
    onSave({
      id: item?.id ?? newId(),
      name: name.trim(),
      kind,
      frequency,
      unitAmount,
      factor: numericFactor,
    });
  }

  return (
    <Modal
      title={item ? "Editar gasto" : "Adicionar gasto"}
      description="Informe uma estimativa do que costuma gastar."
      onClose={onClose}
    >
      <EntryForm id={id} error={error} clearError={clearError} onSubmit={submit}>
        <div className="form-grid">
          <Field label="Nome do gasto" id={`${id}-name`}>
            <input
              className="input"
              id={`${id}-name`}
              name="name"
              type="text"
              autoComplete="off"
              autoCapitalize="sentences"
              enterKeyHint="next"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              placeholder="Ex.: alimentação"
              data-autofocus={!item ? "" : undefined}
            />
          </Field>
          <MoneyField
            id={`${id}-amount`}
            label={
              frequency === "monthly"
                ? numericFactor === 1
                  ? "Valor mensal (R$)"
                  : "Valor por ocorrência (R$)"
                : frequency === "weekly"
                  ? "Valor por semana (R$)"
                  : "Valor por dia (R$)"
            }
            value={amount}
            onChange={setAmount}
            autoFocus={Boolean(item)}
          />
          <Field label="Tipo" id={`${id}-kind`}>
            <Select
              className="select"
              id={`${id}-kind`}
              value={kind}
              onChange={(event) => setKind(event.target.value as BudgetKind)}
            >
              <option value="fixed">Fixo</option>
              <option value="variable">Variável</option>
            </Select>
          </Field>
          <Field label="Frequência" id={`${id}-frequency`}>
            <Select
              className="select"
              id={`${id}-frequency`}
              value={frequency}
              onChange={(event) => {
                const next = event.target.value as Frequency;
                setFrequency(next);
                setFactor(
                  String(next === "daily" ? 30 : next === "weekly" ? 4 : 1),
                );
              }}
            >
              <option value="monthly">Mensal</option>
              <option value="weekly">Semanal</option>
              <option value="daily">Diária</option>
            </Select>
          </Field>
          <details
            className="form-optional"
            open={frequency !== "monthly" || (item?.factor ?? 1) > 1}
          >
            <summary>Repetições no mês</summary>
            <Field
              label="Quantidade"
              id={`${id}-factor`}
              hint="Use 30 para dias, 4 para semanas ou 1 para um valor mensal. Ajuste se precisar."
            >
              <input
                className="input"
                id={`${id}-factor`}
                name="factor"
                type="text"
                inputMode="numeric"
                pattern="[0-9]+"
                enterKeyHint="done"
                autoComplete="off"
                spellCheck={false}
                required
                value={factor}
                onChange={(event) => setFactor(event.target.value)}
                aria-describedby={`${id}-factor-hint`}
              />
            </Field>
          </details>
        </div>
        <div className="money-preview">
          <span>Total mensal</span>
          <strong>
            {monthlyAmount !== null && Number.isSafeInteger(monthlyAmount)
              ? formatMoney(monthlyAmount)
              : "—"}
          </strong>
        </div>
        <FormError error={error} id={`${id}-error`} />
        <FormActions onClose={onClose} label="Salvar gasto" />
      </EntryForm>
    </Modal>
  );
}

export function ReservePlanForm({
  value,
  onSave,
  onClose,
}: {
  value: number;
  onSave: (value: number) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [amount, setAmount] = useState(moneyText(value));
  const [error, setError, clearError] = useFormError(id);
  function submit(event: FormEvent) {
    event.preventDefault();
    const next = parsedAmount(amount);
    if (next === null || next < 0)
      return setError("Informe um valor maior ou igual a zero.", "amount");
    onSave(next);
  }

  return (
    <Modal
      title="Planejar quanto guardar"
      description="Este valor entra no cálculo do dinheiro livre previsto do mês."
      onClose={onClose}
    >
      <EntryForm id={id} error={error} clearError={clearError} onSubmit={submit}>
        <div className="form-grid">
          <MoneyField
            id={`${id}-amount`}
            label="Valor planejado (R$)"
            enterKeyHint="done"
            value={amount}
            onChange={setAmount}
            autoFocus
            hint="Ao guardar o dinheiro, registre um aporte na tela Reserva. O aporte não será descontado novamente do orçamento."
          />
        </div>
        <FormError error={error} id={`${id}-error`} />
        <FormActions onClose={onClose} label="Salvar planejamento" />
      </EntryForm>
    </Modal>
  );
}

export function MovementForm({
  data,
  movement,
  initialKind = "contribution",
  initialDate,
  onSave,
  onClose,
}: {
  data: AppData;
  movement?: Movement;
  initialKind?: MovementKind;
  initialDate?: string;
  onSave: (movement: Movement) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [accountId, setAccountId] = useState(
    movement?.accountId ?? data.accounts[0]?.id ?? "",
  );
  const monthlyDate = movement?.datePrecision === "month";
  const [date, setDate] = useState(
    monthlyDate
      ? movement.date.slice(0, 7)
      : (movement?.date ?? initialDate ?? today()),
  );
  const [kind, setKind] = useState<MovementKind>(movement?.kind ?? initialKind);
  const suggestedAmount = (kind: MovementKind, date: string) => {
    const plan = data.budgets.find((budget) => budget.month === date.slice(0, 7))?.reservePlan;
    return kind === "contribution" && plan ? moneyText(plan) : "";
  };
  const [amount, setAmount] = useState(
    () => movement ? moneyText(movement.amount) : suggestedAmount(kind, date),
  );
  const [amountEdited, setAmountEdited] = useState(false);
  const [note, setNote] = useState(movement?.note ?? "");
  const [error, setError, clearError] = useFormError(id);
  const isLegacyOpening = Boolean(
    movement && movement.id === data.legacy.resolution?.movementId,
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = parsedAmount(amount);
    if (value === null)
      return setError(
        "Informe um valor válido, com até duas casas decimais.",
        "amount",
      );
    const candidate: Movement = {
      id: movement?.id ?? newId(),
      accountId,
      date: monthlyDate ? `${date}-01` : date,
      ...(monthlyDate ? { datePrecision: "month" as const } : {}),
      kind,
      amount: value,
      note: note.trim(),
    };
    const dateIssue = typedDateError(candidate.date);
    if (dateIssue) return setError(dateIssue, "date");
    const issue = validateMovement(data, candidate, movement?.id);
    if (issue) return setError(issue);
    onSave(candidate);
  }

  const hint =
    kind === "withdrawal"
      ? "Digite o valor positivo que saiu do local."
      : kind === "return"
        ? "Rendimento recebido neste local. Use um valor negativo para registrar uma perda."
        : kind === "opening"
          ? "Saldo que já existia antes de começar os registros neste local. Cadastre antes dos aportes e rendimentos."
          : "Valor novo que você guardou neste local.";

  return (
    <Modal
      title={
        movement
          ? "Editar movimentação"
          : `Registrar ${movementLabels[kind].toLowerCase()}`
      }
      description={
        data.accounts.length === 1 ? data.accounts[0].name : undefined
      }
      onClose={onClose}
    >
      <EntryForm id={id} error={error} clearError={clearError} onSubmit={submit}>
        <div className="form-grid">
          <MoneyField
            id={`${id}-amount`}
            label="Valor (R$)"
            allowNegative={kind === "return"}
            value={amount}
            onChange={(value) => {
              setAmount(value);
              setAmountEdited(true);
            }}
            hint={hint}
            autoFocus
          />
          <Field
            label="Tipo de movimentação"
            id={`${id}-kind`}
            hint={
              isLegacyOpening
                ? "Este registro é o saldo inicial confirmado da planilha. Seu tipo permanece como saldo inicial."
                : undefined
            }
          >
            <Select
              className="select"
              id={`${id}-kind`}
              value={kind}
              onChange={(event) => {
                const next = event.target.value as MovementKind;
                setKind(next);
                if (!movement && !amountEdited) setAmount(suggestedAmount(next, date));
              }}
              disabled={isLegacyOpening}
              aria-describedby={isLegacyOpening ? `${id}-kind-hint` : undefined}
            >
              {Object.entries(movementLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          {data.accounts.length !== 1 && (
            <Field label="Local de reserva" id={`${id}-account`}>
              <Select
                className="select"
                id={`${id}-account`}
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
              >
                {!data.accounts.length && (
                  <option value="">Nenhum local cadastrado</option>
                )}
                {data.accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field
            label={monthlyDate ? "Mês" : "Data"}
            id={`${id}-date`}
            hint={
              monthlyDate
                ? "A planilha confirma o mês deste lançamento, sem informar o dia."
                : undefined
            }
          >
            <input
              className="input"
              type={monthlyDate ? "month" : "date"}
              name="date"
              required
              id={`${id}-date`}
              value={date}
              onChange={(event) => {
                const next = event.target.value;
                setDate(next);
                if (!movement && !amountEdited) setAmount(suggestedAmount(kind, next));
              }}
              aria-describedby={monthlyDate ? `${id}-date-hint` : undefined}
            />
          </Field>
          <details className="form-optional" open={Boolean(movement?.note)}>
            <summary>Observação (opcional)</summary>
            <Field label="Observação" id={`${id}-note`}>
              <textarea
                className="input"
                id={`${id}-note`}
                name="note"
                autoCapitalize="sentences"
                rows={2}
                maxLength={500}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Ex.: aporte de outubro"
              />
            </Field>
          </details>
        </div>
        {!data.accounts.length && (
          <p className="form-hint">
            Cadastre um local na tela Reserva antes de registrar movimentações.
          </p>
        )}
        <FormError error={error} id={`${id}-error`} />
        <FormActions
          onClose={onClose}
          label={`Salvar ${movementLabels[kind].toLowerCase()}`}
          disabled={!data.accounts.length}
        />
      </EntryForm>
    </Modal>
  );
}

export function GoalForm({
  data,
  goal,
  onSave,
  onClose,
}: {
  data: AppData;
  goal?: Goal;
  onSave: (goal: Goal) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(goal?.name ?? "");
  const [accountId, setAccountId] = useState(
    goal?.accountId ?? data.accounts[0]?.id ?? "",
  );
  const [target, setTarget] = useState(goal ? moneyText(goal.target) : "");
  const [allocated, setAllocated] = useState(moneyText(goal?.allocated ?? 0));
  const [deadline, setDeadline] = useState(goal?.deadline ?? "");
  const [error, setError, clearError] = useFormError(id);
  const balance = data.movements
    .filter((movement) => movement.accountId === accountId)
    .reduce(
      (sum, movement) =>
        sum +
        (movement.kind === "withdrawal" ? -movement.amount : movement.amount),
      0,
    );
  const otherAllocated = data.goals
    .filter((item) => item.accountId === accountId && item.id !== goal?.id)
    .reduce((sum, item) => sum + item.allocated, 0);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError("Dê um nome ao objetivo.", "name");
    const targetAmount = parsedAmount(target);
    const allocatedAmount = parsedAmount(allocated);
    if (targetAmount === null || targetAmount <= 0)
      return setError("Informe uma meta maior que zero.", "target");
    if (allocatedAmount === null || allocatedAmount < 0)
      return setError(
        "Informe um valor reservado maior ou igual a zero.",
        "allocated",
      );
    const candidate: Goal = {
      id: goal?.id ?? newId(),
      name: name.trim(),
      accountId,
      target: targetAmount,
      allocated: allocatedAmount,
    };
    if (deadline) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(deadline))
        return setError("Informe um mês válido para o prazo.", "deadline");
      candidate.deadline = deadline;
    }
    const issue = validateGoal(data, candidate, goal?.id);
    if (issue) return setError(issue);
    onSave(candidate);
  }

  return (
    <Modal
      title={goal ? "Editar objetivo" : "Criar objetivo"}
      description="Destine parte do saldo de um local a um objetivo. O dinheiro continua no mesmo local."
      onClose={onClose}
    >
      <EntryForm id={id} error={error} clearError={clearError} onSubmit={submit}>
        <div className="form-grid">
          <Field label="Nome do objetivo" id={`${id}-name`}>
            <input
              className="input"
              id={`${id}-name`}
              name="name"
              type="text"
              autoComplete="off"
              autoCapitalize="sentences"
              enterKeyHint="next"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              placeholder="Ex.: reserva de emergência"
              data-autofocus
            />
          </Field>
          <Field label="Local do dinheiro reservado" id={`${id}-account`}>
            <Select
              className="select"
              id={`${id}-account`}
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
            >
              {!data.accounts.length && (
                <option value="">Nenhum local cadastrado</option>
              )}
              {data.accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </Field>
          <MoneyField
            id={`${id}-target`}
            label="Meta (R$)"
            name="target"
            value={target}
            onChange={setTarget}
          />
          <MoneyField
            id={`${id}-allocated`}
            label="Valor já reservado (R$)"
            name="allocated"
            enterKeyHint="done"
            value={allocated}
            onChange={setAllocated}
            hint="Este valor destina dinheiro que já existe no local e não cria um novo aporte."
          />
          <details className="form-optional" open={Boolean(goal?.deadline)}>
            <summary>Prazo (opcional)</summary>
            <Field
              label="Mês para alcançar a meta"
              id={`${id}-deadline`}
              hint="Com um prazo, o objetivo mostra quanto guardar por mês."
            >
              <input
                className="input"
                type="month"
                name="deadline"
                id={`${id}-deadline`}
                min="1900-01"
                max="9999-12"
                value={deadline}
                onChange={(event) => setDeadline(event.target.value)}
              />
            </Field>
          </details>
        </div>
        <div className="money-preview">
          <span>Disponível para este objetivo</span>
          <strong>{formatMoney(Math.max(0, balance - otherAllocated))}</strong>
        </div>
        {!data.accounts.length && (
          <p className="form-hint">
            Cadastre um local na tela Reserva antes de criar objetivos.
          </p>
        )}
        <FormError error={error} id={`${id}-error`} />
        <FormActions
          onClose={onClose}
          label="Salvar objetivo"
          disabled={!data.accounts.length}
        />
      </EntryForm>
    </Modal>
  );
}

export function AccountForm({
  account,
  onSave,
  onClose,
  description = account
    ? "O novo nome aparece em todas as movimentações e objetivos deste local."
    : "Dê um nome ao local onde seu dinheiro está guardado. O registro é manual.",
}: {
  account?: Account;
  onSave: (account: Account) => void;
  onClose: () => void;
  description?: string;
}) {
  const id = useId();
  const [name, setName] = useState(account?.name ?? "");
  const [error, setError, clearError] = useFormError(id);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError("Informe o nome do local.", "name");
    onSave({ id: account?.id ?? newId(), name: name.trim() });
  }

  return (
    <Modal
      title={account ? "Renomear local" : "Adicionar local de reserva"}
      description={description}
      onClose={onClose}
    >
      <EntryForm id={id} error={error} clearError={clearError} onSubmit={submit}>
        <div className="form-grid">
          <Field label="Nome do local" id={`${id}-name`}>
            <input
              className="input"
              id={`${id}-name`}
              name="name"
              type="text"
              autoComplete="off"
              autoCapitalize="sentences"
              enterKeyHint="done"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              placeholder="Ex.: conta corrente ou reserva"
              data-autofocus
            />
          </Field>
        </div>
        <FormError error={error} id={`${id}-error`} />
        <FormActions onClose={onClose} label="Salvar local" />
      </EntryForm>
    </Modal>
  );
}

export function LegacyForm({
  data,
  onSave,
  onClose,
}: {
  data: AppData;
  onSave: (movement: Movement) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [accountId, setAccountId] = useState(data.accounts[0]?.id ?? "");
  const [error, setError, clearError] = useFormError(id);
  const accountHasMovements = data.movements.some(
    (movement) => movement.accountId === accountId,
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (accountHasMovements || data.legacy.status === "resolved") return;
    const value = parsedAmount(amount);
    if (value === null || value < 0)
      return setError(
        "Preencha o saldo exato conferido, maior ou igual a zero.",
        "amount",
      );
    const dateIssue = typedDateError(date);
    if (dateIssue) return setError(dateIssue, "date");
    const candidate: Movement = {
      id: newId(),
      accountId,
      date,
      kind: "opening",
      amount: value,
      note: "Saldo inicial conferido a partir da planilha. Movimentações antigas preservadas na importação, sem datas atribuídas.",
    };
    const issue = validateMovement(data, candidate);
    if (issue) return setError(issue);
    onSave(candidate);
  }

  return (
    <Modal
      title="Conferir reserva da planilha"
      description="Os valores antigos foram preservados. Confirme o saldo atual para começar a acompanhar sua reserva."
      onClose={onClose}
      className="modal-wide"
    >
      <EntryForm id={id} error={error} clearError={clearError} onSubmit={submit}>
        <div className="legacy-review">
          <p className="form-hint">
            As movimentações não têm datas identificadas e os possíveis
            rendimentos não reconciliam com o total exibido. Ainda não entram na
            reserva.
          </p>
          <div className="money-preview">
            <span>Saldo das movimentações antigas</span>
            <strong>{formatMoney(data.legacy.displayedNet)}</strong>
          </div>
          <div className="money-preview">
            <span>Total guardado exibido na imagem</span>
            <strong>{data.legacy.displayedSaved}</strong>
          </div>
          <details>
            <summary>Ver os valores preservados da planilha</summary>
            <p className="form-hint">
              <strong>Entradas e saídas, na ordem da imagem:</strong>
              <br />
              {data.legacy.movements
                .map((value) => formatMoney(value))
                .join(" · ")}
            </p>
            <p className="form-hint">
              <strong>Possíveis rendimentos:</strong>
              <br />
              {data.legacy.possibleReturns
                .map((value) => formatMoney(value))
                .join(" · ")}
            </p>
            {data.legacy.notes.map((note, index) => (
              <p className="form-hint" key={index}>
                {note}
              </p>
            ))}
          </details>
        </div>
        <div className="form-grid">
          <MoneyField
            id={`${id}-amount`}
            label="Saldo exato conferido (R$)"
            value={amount}
            onChange={setAmount}
            autoFocus
            hint="Confira o saldo no banco e preencha todos os centavos."
          />
          <Field label="Data desse saldo" id={`${id}-date`}>
            <input
              className="input"
              type="date"
              name="date"
              required
              id={`${id}-date`}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
          <Field label="Local de reserva" id={`${id}-account`}>
            <Select
              className="select"
              id={`${id}-account`}
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
            >
              {!data.accounts.length && (
                <option value="">Nenhum local cadastrado</option>
              )}
              {data.accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <p className="form-hint">
          O saldo confirmado será registrado uma vez como saldo inicial. Os
          valores antigos continuarão disponíveis para consulta, sem somá-los
          novamente.
        </p>
        {accountHasMovements && (
          <p className="form-error" role="alert">
            Este local já tem movimentações. O saldo inicial precisa vir antes
            dos aportes e rendimentos. Copie os lançamentos que deseja manter,
            remova-os e confirme o saldo; depois, registre-os novamente.
          </p>
        )}
        {!data.accounts.length && (
          <p className="form-hint">
            Cadastre um local na tela Reserva antes de confirmar o saldo.
          </p>
        )}
        <FormError error={error} id={`${id}-error`} />
        <FormActions
          onClose={onClose}
          label="Confirmar saldo inicial"
          disabled={
            !data.accounts.length ||
            accountHasMovements ||
            data.legacy.status === "resolved"
          }
        />
      </EntryForm>
    </Modal>
  );
}

/**
 * Records the balance the bank shows: the difference to what is registered becomes a
 * return (or a loss), or the opening balance of a place without movements.
 */
export function BalanceForm({
  data,
  account,
  initialDate,
  onSave,
  onClose,
}: {
  data: AppData;
  account: Account;
  initialDate?: string;
  onSave: (movement: Movement) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [date, setDate] = useState(initialDate ?? today());
  const [amount, setAmount] = useState("");
  const [error, setError, clearError] = useFormError(id);
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const registered = validDate ? accountBalanceOn(data, account.id, date) : null;
  const shown = parsedAmount(amount);
  const preview =
    validDate && shown !== null && shown >= 0
      ? balanceUpdate(data, account.id, date, shown)
      : undefined;

  function submit(event: FormEvent) {
    event.preventDefault();
    const dateIssue = typedDateError(date);
    if (dateIssue) return setError(dateIssue, "date");
    if (shown === null || shown < 0)
      return setError(
        "Informe o saldo atual, maior ou igual a zero, com até duas casas decimais.",
        "amount",
      );
    const update = balanceUpdate(data, account.id, date, shown);
    if (!update)
      return setError("O saldo informado já é o saldo registrado nessa data. Nada a atualizar.", "amount");
    const candidate: Movement = {
      id: newId(),
      accountId: account.id,
      date,
      kind: update.kind,
      amount: update.amount,
      note: update.kind === "return" ? "Atualização de saldo" : "",
    };
    const issue = validateMovement(data, candidate);
    if (issue) return setError(issue);
    onSave(candidate);
  }

  return (
    <Modal
      title="Atualizar saldo"
      description={account.name}
      onClose={onClose}
    >
      <EntryForm id={id} error={error} clearError={clearError} onSubmit={submit}>
        <div className="form-grid">
          <MoneyField
            id={`${id}-amount`}
            label="Saldo que o local mostra (R$)"
            value={amount}
            onChange={setAmount}
            hint="A diferença para o saldo registrado entra como rendimento, ou como perda se for menor."
            enterKeyHint="done"
            autoFocus
          />
          <Field label="Data do saldo" id={`${id}-date`}>
            <input
              className="input"
              type="date"
              name="date"
              required
              id={`${id}-date`}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
        </div>
        <div className="money-preview">
          <span>Saldo registrado nessa data</span>
          <strong>{registered === null ? "—" : formatMoney(registered)}</strong>
        </div>
        {preview !== undefined && (
          <p className="form-hint" aria-live="polite">
            {preview === null
              ? "O saldo informado é igual ao registrado."
              : preview.kind === "opening"
                ? "Este local ainda não tem movimentações: o valor será o saldo inicial."
                : preview.amount > 0
                  ? `Será registrado um rendimento de ${formatMoney(preview.amount)}.`
                  : `Será registrada uma perda de ${formatMoney(-preview.amount)}.`}
          </p>
        )}
        <FormError error={error} id={`${id}-error`} />
        <FormActions onClose={onClose} label="Atualizar saldo" />
      </EntryForm>
    </Modal>
  );
}
