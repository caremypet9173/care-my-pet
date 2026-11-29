"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import { useState } from "react";
import { ButtonLink } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import type { Pet } from "@/features/pets/types";
import { ReviewForm } from "./review-form";

const DischargeImport = dynamic(() => import("./discharge-import-dialog").then(m => m.DischargeImport), { ssr: false });

export function DocumentIntake({ pet, otherPets }: { pet: Pet; otherPets: Pick<Pet, "id" | "imie">[] }) {
  const pl = useLocale() === "pl";
  const mode = useSearchParams().get("mode");
  const router = useRouter();
  const [handoff, setHandoff] = useState<File | null>(null);
  const profile = `/app/pets/${pet.id}`;
  const path = `${profile}/results/new`;

  if (mode === "choose") {
    return <section className="pets-page document-choice">
      <h1>{pl ? "Co chcesz dodać?" : "What would you like to add?"}</h1>
      <p>{pet.imie}</p>
      <ButtonLink href={path} variant="secondary"><strong>{pl ? "Wynik badania" : "Test result"}</strong>
        <span>{pl ? "Jeden wynik, np. morfologia lub USG" : "One result, such as a blood test or ultrasound"}</span>
      </ButtonLink>
      <ButtonLink href={path + "?mode=discharge"} variant="secondary"><strong>{pl ? "Wypis z lecznicy" : "Clinic discharge"}</strong>
        <span>{pl ? "Karta wizyty lub pobytu z badaniami, lekami i zaleceniami" : "A visit or hospital stay with tests, medications and care instructions"}</span>
      </ButtonLink>
    </section>;
  }
  if (mode === "discharge") {
    return <DischargeImport pet={pet} initialFile={handoff} onClose={() => router.push(profile)} />;
  }
  return <ReviewForm pet={pet} otherPets={otherPets} onDischarge={file => {
    setHandoff(file);
    window.history.pushState(null, "", "?mode=discharge");
  }} />;
}
