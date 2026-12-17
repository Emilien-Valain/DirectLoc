"""Données de démo : celles de actuels/02-confirmation-2-chambres.html, plus les champs
de config que l'hôte a déjà saisis et que le brief propose d'exploiter."""

HOST = {
    "hotelName": "La Maison des Tilleuls",
    "initials": "MT",  # initials() de PublicLayout : « Maison » + « Tilleuls »
    "city": "Dinan",
    "address": "12 rue des Tilleuls, 22100 Dinan",
    "postcode": "22100",
    "phone": "02 96 00 00 00",
    "email": "contact@maison-tilleuls.fr",
    "domain": "maison-tilleuls.fr",
    "checkInTime": "16 h",
    "checkOutTime": "11 h",
    "accessLines": ["Gare de Dinan : 10 min", "Saint-Malo : 30 min"],
    "reviewUrl": "https://g.page/r/xxx",
    "logoUrl": None,
}

STAY = {
    "guest": "Claire Martin",
    "first": "Claire",
    "arrivalDay": "vendredi",
    "arrival": "vendredi 14 mai 2027",
    "departure": "lundi 17 mai 2027",
    "range": "du 14 au 17 mai 2027",
    "nights": "3 nuits",
    "rooms": [
        {
            "name": "Chambre Glycine",
            "short": "Glycine",
            "people": "2 pers.",
            "total": "345,00 €",
            "options": [{"label": "Petit-déjeuner · 2 × 12,00 €", "total": "72,00 €"}],
            "message": "Glycine est au 2e étage, sans ascenseur.",
        },
        {
            "name": "Suite Tilleul",
            "short": "Tilleul",
            "people": "3 pers.",
            "total": "420,00 €",
            "options": [],
            "message": None,
        },
    ],
    "total": "765,00 €",
    "invoice": "F-2027-0042",
}

MESSAGES = {
    "confirmation": "Bonjour Claire, l'arrivée se fait à partir de 16 h. Le code du portail vous sera envoyé la veille.",
    "rappel": "Le code du portail est 4821. Parking dans la cour.",
    "merci": "Merci Claire ! Au plaisir de vous revoir à La Maison des Tilleuls.",
}

SENDER = "« La Maison des Tilleuls via DirectLoc » <reservations@send.directloc.app>"
