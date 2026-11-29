"use client";

import { useLocale } from "next-intl";
import { IconSparkles } from "@tabler/icons-react";
import { ButtonLink } from "@/components/ui/button";
import type { Pet } from "@/features/pets/types";

interface DischargeImportButtonProps {
  pet: Pick<Pet, "id" | "imie"> & { gospodarstwo_id?: string };
  householdId?: string;
  variant?: "primary" | "secondary" | "ghost" | "accent";
  size?: "sm" | "md";
  className?: string;
}

export function DischargeImportButton({
  pet,
  variant = "secondary",
  size = "sm",
  className,
}: DischargeImportButtonProps) {
  const locale = useLocale();
  const pl = locale === "pl";
  return (
      <ButtonLink
        variant={variant}
        size={size}
        className={className}
        href={`/app/pets/${pet.id}/results/new?mode=discharge`}
        title={
          pl
            ? "Zaimportuj wielostronicowy wypis z lecznicy lub wyciąg leczenia (PDF)"
            : "Import clinical discharge or clinic history (PDF)"
        }
      >
        <IconSparkles size={16} aria-hidden="true" />
        <span>{pl ? "Zaimportuj wypis / kartotekę" : "Import clinical discharge"}</span>
      </ButtonLink>
  );
}
