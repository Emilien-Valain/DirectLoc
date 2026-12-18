import { EMAIL_VARIABLES } from "@/lib/email-template";
import { FIXED_ROOM_INFO } from "@/lib/room-info";

/** Liste repliable des variables utilisables dans les messages d'email. */
export default function EmailVariablesHelp({ examples = {} }: { examples?: Record<string, string> }) {
  return (
    <details
      className="mb-4 text-[12.5px]"
      style={{
        padding: "10px 12px",
        background: "var(--admin-surface-2)",
        border: "1px solid var(--admin-border-light)",
        borderRadius: 8,
        color: "var(--admin-text-muted)",
      }}
    >
      <summary className="cursor-pointer font-semibold" style={{ color: "var(--admin-text)" }}>
        Variables : personnaliser selon le client et le logement
      </summary>
      <p className="mt-2 mb-1.5">
        {"Écrivez une variable entre accolades : elle est remplacée dans chaque email. Ex. « Bonjour {client}, votre logement {logement} compte {lits} lits. » Entre parenthèses : ce que verrait le voyageur pour une réservation d'exemple."}
      </p>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5">
        {EMAIL_VARIABLES.map(([name, label]) => (
          <li key={name}>
            <code style={{ color: "var(--admin-primary)", fontWeight: 600 }}>{`{${name}}`}</code> — {label}
            {examples[name] && <Example value={examples[name]} />}
          </li>
        ))}
      </ul>
      <p className="mt-2.5 mb-1 font-semibold" style={{ color: "var(--admin-text)" }}>
        Infos pratiques du logement
      </p>
      <p className="mb-1.5">
        {"Remplies plus bas, dans « Par logement ». Deux façons de les envoyer : écrivez-les directement dans le message de chaque logement, ou placez ces variables dans le message commun, elles prendront la valeur du logement réservé."}
      </p>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5">
        {FIXED_ROOM_INFO.map((f) => (
          <li key={f.key}>
            <code style={{ color: "var(--admin-primary)", fontWeight: 600 }}>{`{${f.key}}`}</code> — {f.label.toLowerCase()}
            {examples[f.key] && <Example value={examples[f.key]} />}
          </li>
        ))}
        <li>+ les infos que vous ajoutez vous-même, avec leur propre variable</li>
      </ul>
    </details>
  );
}

/** Valeur que prendrait la variable pour la réservation d'exemple (même que l'aperçu). */
function Example({ value }: { value: string }) {
  return (
    <span data-testid="email-variable-example" style={{ color: "var(--admin-text)" }}>
      {" "}(« {value} »)
    </span>
  );
}
