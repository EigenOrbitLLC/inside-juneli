"""Makes textrules_cases.json: inputs and the answers of the Python package. The JavaScript port must give the same answers.

    PYTHONIOENCODING=utf-8 python make_textrules_cases.py [folder of the nepali-voice package]"""
import csv
import json
import random
import re
import sys
import unicodedata
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
PACKAGE = Path(sys.argv[1]) if len(sys.argv) > 1 and __name__ == "__main__" else HERE.parents[2] / "20261225-nepali-voice-release" / "nepali-voice"
sys.path.insert(0, str(PACKAGE / "src"))
from eigenorbit_nepali_voice import __version__, normalize  # noqa: E402
from eigenorbit_nepali_voice.lexicon import english_ne as words  # noqa: E402
from eigenorbit_nepali_voice.textnorm import U, sentences  # noqa: E402

NATIVE = str.maketrans("0123456789", "०१२३४५६७८९")
CARRIERS = ["आज {} छ।", "मेरो {} कहाँ छ?", "{} को बारेमा भन्नुहोस्।", "उसले {} मा काम गर्‍यो, अनि फर्कियो।", "{}", "कृपया {} हेर्नुहोस्!", "यो {}ले राम्रो भयो",
            "हामीलाई {} लाई बोलाउन भन", "({}) सही हो", "मूल्य: {}, धन्यवाद।", "\"{}\" भनेको के हो?", "{} देखि सुरु"]
ENDS = ["", "", "", "मा", "को", " मा", " को", " सम्म", "सम्म", " देखि", "लाई", "-मा", " भन्दा", "बाट", " हरू", " बजे", " गते", " साल"]
BS_MONTHS = "वैशाख बैशाख जेठ असार आषाढ साउन श्रावण भदौ असोज आश्विन कात्तिक कार्तिक मङ्सिर मंसिर पुस पौष माघ फागुन फाल्गुण चैत चैत्र".split()
AD_MONTHS = "जनवरी फेब्रुअरी मार्च अप्रिल मे जुन जुलाई अगस्ट सेप्टेम्बर अक्टोबर नोभेम्बर डिसेम्बर".split()
EN_MONTHS = "Jan January feb Feb. march Mar Apr april May june Jul July aug August sep Sept september Oct october nov November Dec december".split()
DAYPARTS = ["", "", "", "बिहान ", "दिउँसो ", "साँझ ", "बेलुका ", "राति ", "भोलिपल्ट बिहान ", "मध्यरात "]
AMPM = ["", "", " AM", " PM", "am", "pm", " a.m.", " p.m.", " A.M.", "P M", " ए.एम.", " पी.एम."]

# English words that are not in the word list, and Nepali typed in Latin letters
UNKNOWN = """abacus aberration ablation accretion adjudicate aerosol affidavit alembic algorithmically amalgam ambidextrous amphitheatre anachronism antechamber apothecary
arboretum armadillo artichoke asphyxiate astrolabe atrium avalanche backhoe bagpipe ballast bandwagon barnacle barometer basilisk bayonet beachcomber belligerent
benevolence bifurcate billowing blacksmith blueprinting bombardier borealis bougainvillea brackish bramble breadcrumbs brouhaha buccaneer buoyancy butterscotch calligraphy
camaraderie candelabra cantilever carburetor cartilage catapult cauliflower centrifuge chandelier chaperone chrysanthemum circumference clandestine cloverleaf cobblestone
coelacanth cogitate colloquial conflagration connoisseur contraband convalescent corduroy cornucopia counterfeit crankshaft crescendo crochet croissant cumbersome curmudgeon
dachshund daffodil decrepit deliquesce dendrite diaphragm dichotomy disheveled doldrums dragonfly drizzle dumbbell earthenware eavesdrop ebullient eccentricity effervescent
eggplant elixir embroidery encyclopedia entanglement ephemeral epidermis epiphany equinox escapade eucalyptus euphoria evanescent exacerbate exuberant facsimile fahrenheit
fiduciary filament flabbergast flamboyant flugelhorn foxglove fractal frankincense furlough gargoyle gazebo geriatric gesundheit gingerbread gizmo glockenspiel gossamer
grapefruit grasshopper gubernatorial gyroscope haphazard harpsichord hedgehog heliotrope hieroglyph hippopotamus honeysuckle hullabaloo hydrangea hypotenuse iceberg
idiosyncrasy igloo impresario incandescent indigo inexorable ingenue insidious irascible isthmus jabberwocky jackknife jamboree jigsaw jubilee juggernaut juxtapose kaleidoscope
kayaking kerfuffle kiosk knapsack knighthood kumquat labyrinth lackadaisical lampshade languish larynx lederhosen leviathan licorice lighthouse limousine lozenge lullaby
luminescence macadamia maelstrom magnanimous malarkey mannequin marzipan mausoleum meander mellifluous metamorphosis metronome miasma millipede mistletoe mnemonic mollusk
moonbeam mosaic mulberry mustache myriad naphtha narwhal nebulous nemesis newfangled nincompoop nomenclature nougat obelisk obfuscate oblique octogenarian omelette onomatopoeia
opalescent orangutan orthography ossify oxymoron pachyderm palindrome panacea pandemonium paraphernalia parsnip pendulum peninsula penumbra perihelion periwinkle phlegm
phosphorescent pinwheel plankton plethora pneumonia poltergeist pomegranate porcupine precipice proboscis propinquity pseudonym psoriasis pterodactyl pumpernickel quagmire
quarantine quasar quicksilver quinoa quixotic rambunctious rapscallion ratatouille reconnaissance rendezvous rhapsody rhinoceros rhododendron rigmarole ruckus sarcophagus
sassafras scaffold schism scintillate scrimshaw scythe serendipity shenanigans silhouette skedaddle skullduggery smorgasbord snorkel solstice somnambulist sousaphone spatula
sphinx spelunking squeegee stalactite stethoscope subterfuge succotash sumptuous surreptitious syzygy tambourine tangerine tapestry thermocouple thingamajig thistle
threshold thwart toboggan topiary tourniquet trapezoid treacherous triskelion trombone troubadour tungsten turquoise ubiquitous ukulele umbrage unequivocal ungainly unicycle
vagabond ventriloquist vermicelli vestibule vicissitude vinaigrette vuvuzela walkabout wanderlust warthog weatherproof whatchamacallit wheelbarrow whippersnapper whirligig
wildebeest windowsill wrought xylophone yachtsman yesteryear zenith zephyr zeppelin zigzag zucchini xyz kfc hmm rhythm tsk brrr qwerty asdf
teachings rechargeable unhappily overcooked playfulness neighbourhoods fastest friendliness carelessly manageable unlocked prepaid supermarkets multiplayer cybersecurity
don't isn't they're teacher's students' o'clock y'all John's rock'n'roll e-mail re-open non-stop well-being home-page wi-fi co-founder x-ray t-shirt mother-in-law pre-order""".split()
ROMAN = """mero timro tapaiko hamro ghar gharma gharbata sathiharulai sathisanga aamalai baubata khana khanchhu khaanchhu khaera khandaina khandaichhu piyera piunchha janchhu jaanchhu
jandaina jandaichhau gayo gaeko gaisakyo aayo aaeko aaunu aaunuhos aaunuhunchha garchhu gardaichhu gardina garnuhos garnuparchha garera gariraheko garthyo gareko garaula garau
bhanchhu bhandaichhu bhannuhos bhanera lekhchhu lekhera lekhdaichhu padhchhu padhdaichhu padhnuhos padheko suneko sunnuhos sunera sutchhu sutisakyo hernuhos heraula hereko
herdaichhu basnuhos baseko basthyo dinuhos dinuhunchha dieko liera linuhos linchhu bajau bajaunu pathayo pathaunuhos pathaidinus samjhauna bujhina bujheko bujhnubhayo
pokharaa kathmaandu bhaktapur lalitpurma chitwanbata dhankutaa jhapali butwalko nepaalko himaalma sagarmathaa annapurnaa machhapuchhre dhaulagiri gosaikunda rarataal
raamro raamrai naraamro thulo thulokura saano sanosano ekdamai dherai dheraijana alikati kasari kinabhane kahile kahilekahi jahile tyasaile tyaspachhi
biraalo kukurlai gaaibhaisi chhimeki chhimekilai buhaari jwaaisaheb kaakaakaaki bhatijo bhanjibhai didibahini daajubhai saasu sasura maamaghar
dhanbahadur dilmaya krishnaprasad harikumari ramnath shivaraj sundarnagar bhimgaun naubise kalanki thamelchowk ratnapark simaltar ghyampesal
chhyangra dhindo gundruk sinki kwati selroti yomari chatamari lapsi aalu kauli bhindi chamsur rayosaag tarkaarima achaarko
swasthya bishwabidhyalaya mantralaya nirwachan rastriya antarrastriya bikaasko yojanaa karyakram samudayik sahakaari mahanagarpalika udghatan pradhanmantri
kshetra gyan gyaani krishna kripaya kriti pragya bidhyarthi shikshya sikshakharu adhyayan anusandhan parikshyama uttirna praadhyapak
maile timile usle hamile unle mailai timilai usko unko yesko tyesko yaha tyaha kaha kati kina kun kasle kasko
hunchha hunna hudaina hunuhunchha huncha chha chhaina chhan chhau thiyo thie thiena bhayo bhaeko bhaena bhaisakyo parchha pardaina parne paryo sakchhu sakdina sakincha
namaste dhanyabaad subhakamana pheribhetaula ramailo khusi dukhi bhokaeko tirkha thakeko nidra sapana biramiharu ausadhi""".split()
ROMAN_LINES = """mero man parne khana momo ho|ma ghar ma chu|dai le naya laptop kinyo|pani khanu cha|ma pani aauchu|timi kaha chau?|tapai lai kasto cha|malai pani deu
tyo tara kati chamkilo cha|tara ma jana sakdina|jana thalyo|5 jana manche|chiya patti kinna jau|baisakh 5 gate|paisa chain|bhancha ko light banda gara|sathi haru ko ghar
bhana ma aauchu|yo ko ho|bus ma jam cha|music band ko song|sanga ko sathi|ghar samma pugna 10 min lagcha|aama lai phone gara|school bata aayera khaja khau
man lagena|the pani|sun ko mulya badhyo|hat dhou|din ma 3 patak khanu|gate 5 ma|tin jana|ma ko hu ra|eti pani deu na|pani parcha bholi|bholi pani parcha?
BUY ONE GET ONE|SALE SALE FREE|PLEASE SIT DOWN NOW|STOP the BUS|8 GB RAM|8 जीबी ram|16 GB ram|5 m|10 min|NEPAL TELECOM को SIM|DO NOT ENTER|TV on gara""".replace("\n", "|").split("|")

BY_HAND = """|  |।|?!|,,, ,|😀|नमस्ते 😀 साथी|🇳🇵 नेपाल|नेपाल🙏|👨‍👩‍👧 परिवार|❤️ माया|a|A|x|१|0|-|–|...|राम…|(राम)|राम (श्याम) हरि|"राम"|‘राम’|राम-श्याम|राम–सीता|राम — सीता|राम/सीता|राम / सीता|क|ॐ नमः शिवाय
राम\u200dश्याम|क्\u200dष|र्\u200dयाम|न्\u200cयु|१\u200b२|\ufeffनमस्ते|राम\u00a0सीता|राम\u2009५|राम\u202f५|न\u00adमस्ते|५\u20115|−5 डिग्री|\ue000५|राम\ue000 मा|घर\ue000|\x07राम|राम\x00|राम\u2028सीता|राम\r\nसीता|\tराम\t
राम गयो\nसीता आइन्|राम गयो।\nसीता आइन्|राम,\nसीता|# शीर्षक\nपाठ|## १. सुरु\n- पहिलो\n- दोस्रो\n* तेस्रो|१. राम\n२. सीता\n३) हरि|• एक\n• दुई|**मोटो** पाठ|*तेर्सो* पाठ|__a__ ~~b~~ `code`|```\nprint(1)\n``` पछि|[नेपाल](https://example.com) हेर|![चित्र](a.png) हो
दु:ख|दु: ख|अन्त:करण|पुन: आउनु|प्राय: सबै|दुःख|राम: सीता|क| ५|राम|सीता|राम| सीता|राम।।|राम॥|राम ।सीता|राम।सीता|राम!!!|के?!|के??|राम ,सीता|राम , , सीता|राम;सीता|राम:सीता|ए, ।|। राम|, राम,
½ किलो|२½ किलो|1½ कप|¼|3 ¾ घण्टा|⅓ भाग|2⅔|१/२|3/4 भाग|1 1/2 kg|2 3/4 कप|2 1/4|5/7|1/3|2/3 दिन|2/4 दिन|3/4 जना|5/0|7/100|12.5/3|1/2/3|1 / 2
डा. राम|डा.राम शर्मा|डा. |प्रा. लि.|नेपाल प्रा.लि.|प्रा.लि. मा|वि.सं. २०८१|वि.सं. २०८१/०५/१२ मा|ई.सं. 2024|ई.पू. ५००|नं. ५|नं.५|न. ५|न. राम|इ. श्याम|इ.|ई. ५|मो. 9841234567|मो.|सा. ५|५ लि. दूध|लि.|५ लि.|के.जी. ५|५ के.जी.|५ कि.मि.|५कि.मि. टाढा|क्र.सं. १|आ.व. २०८०/८१|आ. व. 2080/81|एस.एल.सी. पास|एस.एल.सी.|क.ख.ग.|फोन नं. 01-4412345|फो.नं. 01-5512345|का.म.न.पा. मा|उ.म.न.पा.|स्व. राम|अधि. ५|अधि. सीता|पृ. १२|डा. को|डा. मा|से.मि. ५|ग्रा. (५)|डा.,|डा.?
Dr. Ram|dr. sita|Mr. Smith|Mrs. X|Ms. Y|Prof. Z|No. 5|no.5|etc.|a/c 12345|A/C नम्बर|vs|राम vs. श्याम|e.g. राम|i.e.|U.S.A.|U.S. मा|a.m.|B.S. 2081|A.D. 2024|Ph.D.|B.Sc. गरे|Er. हरि|M.B.B.S.|J.K. Rowling
www.example.com|https://example.com/a/b?x=1#y|http://eigenorbit.ai|eigenorbit.ai मा|नेपाल.com|example.com.np|test@example.com|a.b-c@mail-x.co.uk|nepal123@gmail.com लाई|x.y.org/path/|https://|www.|foo.bar|file.txt|ekantipur.com हेर|https://ne.wikipedia.org/wiki/नेपाल
9841234567|98-41234567|984-1234567|9841 234 567|9841-234-567|+977 9841234567|+977-1-4412345|+1 (555) 123|+9779841234567|01-4412345|061-520123|9651234567|984123456|98412345678|1660-01-12345|०१-४४१२३४५|९८४१२३४५६७
OTP 123456|OTP is 4821|तपाईंको OTP: 90817|PIN 0042|पिन कोड ४४६००|कोड: 7788|password 1234|ID-55|खाता नम्बर 00112233445566|खाता नं. ०१२३४५|account number 12345678901234|कोठा नम्बर 305|कोठा नं. ३०५ मा|room no. 12|code 5 km|कोड 5 जना|OTP 12.5|ओटीपी 456 789|फोन नम्बर 98412-34567|नागरिकता नं. 27-01-75-01234|दर्ता नम्बर 1/2|passcode 9|ID 7:30|CVV 123
007|0|00|000123|12345678901|123456789012345678901234567890|1,00,00,000|1,000|10,00,000|2,91,64,578|1,234,567|12,34|1,2,3|1,23,45|1,2345|99,99,99,99,99,999|1,000.50|5.|.5|5.0|5.00|5.05|0.5|0.25|1.5|2.5|3.5|10.5|100.50|2.50|9007199254740993|1,00,00,00,00,00,00,000|99,99,99,99,99,99,99,999|१,२३,४५,६७,८९,०१२|12345678901234567890 औँ|9007199254740993औँ|99999999999999999999th|#12|# 9007199254740993|#५
1.2.3|192.168.1.1|v2.5|v 1.10.3|V3.14159|10.0.0.255:8080|3.14.15.92
१औँ|1औँ|२औँ|३रो|3री|३रा|१लो|१ली|१ला|४थो|4थी|५औं|६औँ|९औँ|10औँ|१००औँ|१००ौँ|१०००औँ|२१ औँ|२१औंमा|1st|2nd|3rd|4th|11th|100th|21st Street|7ठौँ|५लोक
5G|4K|8K|2K|4k|10k|10K|A4|MP3|H1N1|COVID-19|F-16|iPhone15|iPhone 15 Pro|B12|G20|5g फोन|3D|2x|2X|2 X|10x|x2|4x4|1080p|720p|90s|1990s|CO2|H2O|WD40|A1B2C3|R2D2|Windows11|GTA5|USB3.0|MI17|7up|24x7|24/7|24 × 7|50/50|50-50|3M|9mm|100W|5V|3 V|120V|2G|2 G|5D|100G|0.5G
120/80|BP 120/80|B.P. 130/90 छ|रक्तचाप 120/80|प्रेसर: १४०/९०|ब्लड प्रेसर अहिले 110 / 70|blood pressure is 120/80
2+2|2 + 2 = 4|2+2=?|5-3=2|5 × 3|5x3|5*3=15|10 ÷ 2|10/2=5|1+2+3|3-2|२ + २ = ?|7 - 4 =|1.5+2.5=4|5 x 3 = 15|2 = 2
7:30|7:00|12:00|0:00|00:15|12:45|24:00|25:00|7:60|7:5|1:30|2:30|3:30|11:45|12:45 PM|1:15|23:59|13:07|7:30:15|1:20:35|0:00:00|2:05:00 PM|7:30 बजे|7:30 बज्यो|7:07 बज्यो|7:30 बजेर|7:10 बज्न|7:30मा|7:30 मा|7:30-मा|7:07 मा|७:३०|बिहान 7:30|बेलुका 7:30 बजे|राति 11 PM|7 AM|7PM|7 p.m.|7 pm मा|13 PM|12 AM|12 PM|5 am देखि|1:2|2:1|16:9|100:3|५ : ३|+5:45|GMT+5:45
9-5|9 AM - 5 PM|9 AM-5 PM|9-5 PM|9:00-17:00|10:00 - 17:00|10 बजे-5 बजे|10-5 बजे|10 देखि 5 बजे|10 देखि 5 बजेसम्म|बिहान 10 देखि बेलुका 5 बजेसम्म|7:30 PM to 9:15 PM|7:30–9:15 मा|11 PM-2 AM|8 to 10|8 to 10 PM को|8-10 AM लाई|25-26 बजे
2-3|2-3 जना|8-12 दिन|5-3|10-15%|10–15 kg|2.5-3.5 kg|1.5-2 घण्टा|1,000-2,000|100-200 रुपैयाँ|रु 100-200|रु. 1,000 - 1,500 मात्र|$5-10|$5-10 million|10 - 20|10-11|9-10|3-3|2010-2015|2070-75|१९९०-२०००|2019-2021 मा|1950 – 1960
2081-05-12|2081/5/12|२०८१/०५/१२|२०८१-०५-१२ गते|2081.05.12 मा|2024-01-15|2024/01/15|15/01/2024|12/25/2024|31-12-2023|32/1/2080|2081/13/5|2081/1/33|2024-02-31|2024/25|2081/82|2081/83|1999/00|सन् 2024-01-15|वि.सं. 2081-1-1|B.S. 2081/2/3|A.D. 2050/1/1|विक्रम संवत् 2000/1/1 मा|2039/1/1|2040/1/1|99/12/31|2024-1-5T10:30
Jan 5|January 5, 2024|Jan 5th|5 Jan|5th January 2024|the 5th of May|May 2024|may 5|I may 5|Dec 25, 1999 मा|25 Dec को|Sept 1|sep 30|32 Jan|Jan 32|March 2020|Marching 5|1 June, 2021|Aug. 15|मे ५|जनवरी 5|जनवरी 5 तारिख|जनवरी 5 मा|वैशाख 5|वैशाख ५ गते|असार १५ मा|असार 15 को|भदौ 33|साउन 32|माघ 5 दिन|पुस 10-15|फागुन ७, २०७९|चैत 5 जना|सन् 1990|सन् 2024|सन 1990|साल 2081|संवत् 2072|1990 मा|1990 को दशक|1990 साल|1100 साल|1500 रुपैयाँ|1999|2000|1984 देखि|1850बाट
रु 500|रु. 500|रु.500|रु.५००/-|रू १,२५०|Rs 500|Rs. 500|rs.500|NPR 1,000|NRs. 25|रुपैयाँ 500|500 रुपैयाँ|५०० रु|५०० रु.|500/-|$5|$ 5|US$ 5|USD 100|100 USD|€20|£3.50|¥500|₹100|₹ 1.5 lakh|INR 50|भारु 100|AUD 20|₨ 50|$5.99|$0.99|$0.50|$5.00|$5.5|$5.555|$1,234.56|$1.5 million|$2 billion|रु 1.5 करोड|रु ५ लाख|रु 2.5 लाखको|रु -500|रु. 50/kg|रु 100/दिन|$10/hour|रु 200/ लिटर|रु 5 हजार|रु 10k|500 रु. मात्र|रु 500 मात्र रुपैयाँ|Rs 500 rupees|$5 डलर|रु|रु.|रु. मा|$|€ र £|10 lakh rupees|5 crore|2.5 million|१.५ अरब|१० अरब रुपैयाँ|3 thousand|5k रुपैयाँ
5 km|5km|5 KM|5 Km|5 kms|100 km/h|60 kmph|km/h|5 m/s|3 mph|km/hr|10 kg|10KG|10 Kg|2.5 kg|0.5 kg|1.5 kg|1.5 L|500 ml|500mL|5 l|37°C|98.6°F|37 ° C|-5°C|-5 °C|(-5°C)|राम -5|- 5|५°|45%|45 %|4.5%|५०%ले|100 percent|5 MB|16GB|1TB|100 Mbps|50 Hz|2.4GHz|60 W|1500 kWh|4000mAh|5 min|5 mins|10 sec|5 s|5s|2 hrs|2h 30m|2 hr 15 min|1h5m|3 days|5 people|10 times|5 sq ft|100 sq km|5 km²|5 m²|2 m³|6 ft|5'6"|6 feet 2 inches|5 xyz|5 kgs को|5kg मा|5 m मा|5 mm|2 x|5 day|24 hour|१० कि.मि.|२५ से.मि.|५ मि.|५ मि. दौड|१०० मि. दौड|३ मि. उचाइ|20 से.|५ मि.,|1 dollar|25 cents|5 euro|30 fps|3℃|5℉
९० सै|50सै|5सै|100 सै|2 सै|२.५ किलो|३.५ घण्टा|४.५|0.5 घण्टा|१.५ करोड|1000 मिटर|१० % छुट|राम10|10राम|क५|५क|राम५मा|5मा|5 मा|5को|5 को|5-को|5 जना|5 वटा|५वटा|-5|राम-5|5-|--5|5--6|+5|+ 5|5+|~5|<5>|5=5|5&6|5@6|#राम|राम#5|५%|%|°|&|@|राम & सीता|a@b|~|=|+|_|\\|<b>राम</b>|{राम}|[राम]|राम_सीता|राम*सीता|€|राम's|café|café मा|naïve|Zürich|Ünïcödé ß|你好|привет|Ελλάδα|日本語 ५|الف|বাংলা|ગુજરાતી ૫|𝐀𝐁|x²|5²|²|①|Ⅳ|१२३४५६७८९०१२
Tara|tara|Ram|RAM|ram|US|us|IT|it|AI|ai|PDFs|CEO's|CEOs|ChatGPT|DeepMind|McDonald|MacBook|iPhone|YouTube|WiFi|Wi-Fi|WIFI|wifi|eSIM|LaTeX|JavaScript|ABCDEFG|QWRTP|NASA|Nasa|UNESCO|aaaaaaaa|zzzz|don't|DON'T|it's|o'|'o|a-b|a-b-c|A-B|X-ray|anti-virus|un-happy|co-op|e-book|bhajans|momos|sathis|laptops|buses|kg|Kg|KB|mm|cm|GB|rock 'n' roll|O'Brien's|x-X|to-do|follow-up|AC-DC|re-elect|pre-test|self-made|mini-bus|over-cooked"""


def split_hand(text):
    return [x for line in text.split("\n") for x in line.split("|")]


def grouped(rng, n):
    """1234567 with Indian or Western commas, or none."""
    s = str(n)
    how = rng.random()
    if how < 0.4 or len(s) < 4:
        return s
    if how < 0.6:
        return f"{n:,}"
    head, tail = s[:-3], s[-3:]
    parts = []
    while head:
        parts.insert(0, head[-2:])
        head = head[:-2]
    return ",".join([*parts, tail])


def generated(rng, count):
    """Random inputs for every rule, in the ways people type them."""
    r, c = rng.randint, rng.choice
    units = list(U)
    num = lambda: grouped(rng, r(0, 10 ** r(1, c([3, 5, 9, 13]))))
    dec = lambda: num() + "." + c(["5", "5", "0", "00", "25", "50", str(r(0, 9)), str(r(0, 999)), "05"])
    any_num = lambda: c([num, num, dec])()
    small = lambda: str(r(0, 40))
    clock = lambda: c([f"{r(0, 12)}:{r(0, 59):02d}", f"{r(0, 24)}:{c(['00', '15', '30', '45'])}", f"{r(1, 12)}"])
    cur = lambda: c(["रु ", "रु. ", "रु.", "रू", "Rs ", "Rs. ", "rs.", "NPR ", "NRs ", "$", "$ ", "US$", "USD ", "€", "£", "₹", "¥", "INR ", "भारु ", "₨", "रुपैयाँ ", "aud "])
    scale = lambda: c(["", "", " लाख", " करोड", " हजार", " अरब", " खर्ब", " सय", " lakh", " crore", " million", " billion", "k", " thousand", "K", " bn", " mn"])
    kinds = [
        lambda: any_num(),
        lambda: c(["-", "−", "–", "- "]) + any_num(),
        lambda: any_num() + c(["%", " %", " percent", " प्रतिशत", "٪"]),
        lambda: f"{r(0, 12)}/{r(0, 12)}",
        lambda: f"{r(1, 12)} {r(1, 4)}/{r(1, 5)}",
        lambda: f"{r(1, 9)}{c('½¼¾⅓⅔')}" + c(["", " किलो", " घण्टा", " kg"]),
        lambda: c(["98", "97", "96"]) + c(["", "4", "4-", "-", " "]) + "".join(str(r(0, 9)) for _ in range(r(6, 9))),
        lambda: "98" + str(r(10, 99)) + c("- ") + str(r(100, 999)) + c(["-", " ", ""]) + str(r(100, 999)),
        lambda: c(["+977 ", "+977-", "+977", "+1 ", "+91-"]) + c(["98", "1-", "97"]) + str(r(10 ** 6, 10 ** 8)),
        lambda: "0" + str(r(1, 99)) + "-" + str(r(10 ** 4, 10 ** 8)),
        lambda: c(["OTP", "PIN", "पिन", "कोड", "code", "ओटीपी", "ID", "खाता नं.", "password", "कोठा नम्बर", "room no.", "CVV", "दर्ता नम्बर"]) + c([" ", ": ", " is ", " हो ", "-", " नं. ", ""]) + c([str(r(0, 10 ** r(1, 9))), f"{r(100, 999)} {r(100, 999)}", f"{r(10, 99)}-{r(10, 99)}-{r(1000, 9999)}"]),
        lambda: str(c([r(1, 12), r(1, 130), r(1, 10 ** 6)])) + c(["औँ", "औं", " औँ", "लो", "रो", "रा", "री", "थो", "थी", "ठौँ", "ला", "ली", "st", "nd", "rd", "th"]),
        lambda: any_num() + c(["-", " - ", "–", " – ", "देखि ", " देखि ", " to "]) + any_num() + c(["", "", " जना", " दिन", " किलो", "%", " kg", " बजे", " लाख"]),
        lambda: f"{(a := r(1, 12))}-{a + 1}" + c(["", " जना", " दिन", " घण्टा", " kg"]),
        lambda: cur() + c(["", "", "", "-"]) + any_num() + scale() + c(["", "", "/-", " मात्र", " रुपैयाँ", "/kg", "/ दिन", "/month"]),
        lambda: any_num() + scale() + c([" रु", " रु.", " रुपैयाँ", "/-", " USD", " डलर", " Rs.", "$", " €"]),
        lambda: cur() + any_num() + c(["-", " - ", "–"]) + c(["", "", cur()]) + any_num() + scale(),
        lambda: any_num() + c(["", " "]) + c(units),
        lambda: any_num() + c(["", " "]) + c(units).upper(),
        lambda: any_num() + c(["-", " - ", "–"]) + any_num() + c(["", " "]) + c(units),
        lambda: any_num() + scale() + c(["", " जना", " वटा", " मानिस"]),
        lambda: any_num() + c([" मि.", " से.", " कि.मि.", " से.मि.", " लि.", " के.जी.", "ग्रा."]) + c(["", " दौड", " लामो", ",", " पछि", " उचाइ"]),
        lambda: "{}{s}{}{s}{}".format(r(1900, 2100), c([r(1, 13), f"{r(1, 12):02d}"]), c([r(1, 33), f"{r(1, 30):02d}"]), s=c("-/.")) + c(["", " गते", " तारिख"]),
        lambda: "{}{s}{}{s}{}".format(r(1, 32), r(1, 13), r(1950, 2090), s=c("-/.")),
        lambda: c(["वि.सं. ", "वि. सं. ", "बि.सं. ", "ई.सं. ", "सन् ", "B.S. ", "AD ", "विक्रम संवत् ", "वि.स. "]) + c([str(r(1900, 2100)), f"{r(1900, 2100)}/{r(1, 12)}/{r(1, 30)}", f"{r(1990, 2090)}-{r(1, 12):02d}-{r(1, 30):02d}"]),
        lambda: f"{(y := r(1998, 2090))}/{(y + c([1, 1, 1, 2])) % 100:02d}",
        lambda: c(BS_MONTHS) + " " + str(r(0, 34)) + c(["", "", " गते", " मा", " दिन", ", 2081"]),
        lambda: str(r(1990, 2090)) + " साल " + c(BS_MONTHS) + " " + str(r(1, 32)) + " गते",
        lambda: c(AD_MONTHS) + " " + str(r(0, 33)) + c(["", "", " तारिख", " मा", " को", ", 2024"]),
        lambda: c(EN_MONTHS) + c([" ", ". ", "  "]) + str(r(0, 33)) + c(["", "", "st", "th", "nd"]) + c(["", "", ", 2024", " 1998", " 2081"]),
        lambda: str(r(0, 33)) + c(["", "", "st", "th"]) + c([" ", " of "]) + c(EN_MONTHS) + c(["", "", " 2024", ", 1887"]),
        lambda: c(EN_MONTHS) + " " + str(r(1000, 2100)),
        lambda: c(DAYPARTS) + clock() + c(AMPM) + c(["", "", " बजे", " बजेदेखि", " बज्यो", " बजेर", " बज्न"]),
        lambda: f"{r(0, 26)}:{r(0, 61):02d}:{r(0, 61):02d}" + c(AMPM),
        lambda: c(DAYPARTS) + clock() + c(AMPM) + c(["-", " - ", "–", " to ", " देखि ", " बजे देखि "]) + c(DAYPARTS) + clock() + c(AMPM) + c(["", "", " बजे", " बजेसम्म", " बजे सम्म"]),
        lambda: f"{r(1, 200)}:{r(1, 200)}",
        lambda: c(["सन् ", "साल ", "संवत् ", ""]) + str(r(1000, 2200)) + c(["", " मा", " साल", " को दशक", " देखि", "को"]),
        lambda: f"{r(1100, 2199)}{c(['-', ' - ', '–'])}{r(1100, 2199)}",
        lambda: any_num() + c(["+", " + ", "-", " - ", "×", " x ", "*", "÷", "/"]) + any_num() + c([" = ", "=", " =", ""]) + c([any_num(), "?", ""]),
        lambda: " + ".join(any_num() for _ in range(r(2, 5))),
        lambda: c(["BP ", "B.P. ", "प्रेसर ", "रक्तचाप: ", "blood pressure "]) + f"{r(70, 200)}/{r(40, 120)}",
        lambda: ".".join(str(r(0, 255)) for _ in range(r(3, 5))),
        lambda: c(["v", "v.", "V ", "version "]) + ".".join(str(r(0, 30)) for _ in range(r(2, 4))),
        lambda: "".join(c("ABCDEFGHKMPSTX") for _ in range(r(1, 4))) + c(["", "-"]) + str(r(0, 10 ** r(1, 5))) + c(["", "", "a", "Pro", "x"]),
        lambda: str(r(0, 10 ** r(1, 4))) + "".join(c("abcdghkmpstxGKMP") for _ in range(r(1, 4))),
        lambda: small() + c(["h ", " hr ", "h", " hrs "]) + small() + c(["m", " min", " mins", "min"]),
        lambda: str(r(1, 130)) + c(["सै", " सै"]),
        lambda: c(["#", "# ", "नं. ", "No. ", "क्र.सं. "]) + str(r(0, 10 ** r(1, 6))),
        lambda: "0" * r(1, 3) + str(r(0, 10 ** 5)),
        lambda: str(r(10 ** 10, 10 ** 22)),
        lambda: ",".join(str(r(0, 9999)) for _ in range(r(2, 5))),
    ]
    glue = ["", " ", " ", "  ", ", ", "। ", " र ", "\n", " - ", "/", "; ", "! ", " 😀 ", "\u200b ", "\u00a0", " (", ") ", "...", " तर ", "? "]
    out = []
    for i in range(count):
        s = kinds[i % len(kinds)]() + c(ENDS)
        if rng.random() < 0.3:
            s += c(glue) + c(kinds)() + c(ENDS)
        s = c(CARRIERS).replace("{}", s)
        if rng.random() < 0.5:
            s = s.translate(NATIVE)
        if rng.random() < 0.08:
            s = s.replace(" ", c(["  ", "\u00a0", "\t", "\u2009", " \u200b", "\n"]))
        out.append(s)
    return out


def lexicon_words(rng, count):
    """Words of the list, each in a Nepali sentence, sometimes in capitals or with an ending."""
    keys = [*words.WORD, *words.NAME, *words.ACRO, *words.UNIT]
    out = []
    for w in rng.sample(keys, count):
        w = rng.choice([w, w, w, w.capitalize(), w.upper(), w + "s", w + rng.choice(["ma", "ko", "lai", "haru", "ing", "ed", "er"])])
        out.append(rng.choice(CARRIERS).replace("{}", w + rng.choice(ENDS)))
    return out


def unknown_words(rng, count):
    """Words that are not in the list: changed, joined and made-up ones, English and Nepali."""
    english = [w for w in words.WORD if w.isalpha() and w not in words.NEPALI and len(w) > 3]
    nepali = [w for w in words.NEPALI if w.isalpha() and len(w) > 2]
    c = rng.choice
    kinds = [
        lambda: c(english) + c(["z", "ish", "ness", "ify", "able", "ly", "er", "ing", "est", "o", "ment", "ful", "ie", "'s", "s"]),
        lambda: c(["un", "re", "pre", "mis", "over", "anti", "tele", "sub"]) + c(english),
        lambda: c(english) + c(english),
        lambda: (w := c(english))[: (i := rng.randrange(1, len(w)))] + c("aeioubdglmnprst") + w[i:],
        lambda: (w := c(english))[: (i := rng.randrange(1, len(w)))] + w[i + 1:],
        lambda: (w := c(nepali))[: (i := rng.randrange(1, len(w)))] + c("aeiouh") + w[i:],
        lambda: c(nepali) + c(["ma", "ko", "lai", "le", "haru", "bata", "sanga", "nai", "harulai", "samma", "pur", "raj", "nagar"]),
        lambda: c(nepali)[:-2] + c(["chhu", "dai", "era", "eko", "nuhos", "daina", "yo", "chha", "daichha", "nubhayo", "thyo", "la", "au", "aula"]),
        lambda: "".join(c(["ka", "kha", "ga", "chha", "ja", "ta", "tha", "da", "dha", "na", "pa", "bha", "ma", "ya", "ra", "la", "wa", "sha", "ri", "ti", "ni", "pu", "gau", "ndra", "aa", "ee", "i"]) for _ in range(rng.randint(2, 5))),
        lambda: "".join(c("aaeeiioubcdfghklmnprstvwy") for _ in range(rng.randint(2, 9))),
    ]
    out = []
    for i in range(count):
        w = kinds[i % len(kinds)]()
        if rng.random() < 0.2:
            w = c([w.capitalize(), w.upper(), w + "-" + c(english), "'" + w + "'", w + "’s"])
        if rng.random() < 0.3:
            w = c(nepali) + " " + w + " " + c(nepali)
        out.append(rng.choice(CARRIERS).replace("{}", w))
    return out


def english_checks():
    """The inputs of the package's own tests/check_english.py: "word = answer" and "sentence => answer"."""
    out = []
    for block in re.findall(r'"""(.*?)"""', (PACKAGE / "tests" / "check_english.py").read_text(encoding="utf-8"), re.S)[1:]:
        for item in re.split(r"\s;\s|\n", block.strip()):
            for mark in (" => ", " = "):
                if mark in item:
                    out.append(item.split(mark)[0].strip())
                    break
    return out


def long_texts(rng, spoken, count):
    """Spoken text of every length, for sentences(): with commas, with linking words, with neither."""
    out = ["", " ", "।", "राम।", "राम। सीता? हरि!", "राम।।", "?राम", " राम । ", "क" * 130, "क" * 300 + " ख", "क " * 150, ("क" * 59) + ", " + "ख " * 60, ("क" * 58) + ", " + "ख " * 60,
           ("क" * 60) + " र " + "ख " * 60, ("क" * 61) + " र " + "ख " * 60, "𝐀 " * 120, "\u2028राम\x1f। \ufeffसीता"]
    for i in range(count):
        n, parts = rng.randint(30, 700), []
        while sum(map(len, parts)) < n:
            s = rng.choice(spoken).rstrip("।?! ")
            parts.append(s + rng.choice([[" "], [", "], [" र ", " तर ", " अनि ", " त्यसैले ", " किनभने ", " भने ", " वा ", " "], ["। ", "? ", "! ", ", ", " "]][i % 4]))
        out.append("".join(parts))
    return out


def answers(texts):
    """[text, answer] without repeats; a text on which the package itself fails is reported and left out."""
    out, failed = [], []
    for t in dict.fromkeys(texts):
        try:
            out.append([t, normalize(t)])
        except Exception as ex:
            failed.append((t, repr(ex)))
    return out, failed


def main():
    rng = random.Random(20261225)
    rows = list(csv.DictReader(open(PACKAGE / "tests" / "sentences.tsv", encoding="utf-8", newline=""), delimiter="\t", quoting=csv.QUOTE_NONE))
    groups = {
        "package sentences": [x["text"] for x in rows], "package English checks": english_checks(), "by hand": split_hand(BY_HAND),
        "lexicon words": lexicon_words(rng, 700), "unknown words": [rng.choice(CARRIERS).replace("{}", w) for w in UNKNOWN + ROMAN] + ROMAN_LINES + unknown_words(rng, 1000),
        "generated": generated(rng, 3200),
    }
    cases, seen = {}, set()
    for name, texts in groups.items():
        got, failed = answers([t for t in texts if t not in seen])
        seen.update(texts)
        cases[name] = got
        print(f"{name}: {len(got)}")
        for t, why in failed:
            print("   the Python package fails on", ascii(t), why)
    spoken = [b for name in cases for a, b in cases[name] if 5 < len(b) < 200]
    pieces = [[t, limit, sentences(t, limit)] for t in long_texts(rng, spoken, 120) for limit in (120, 220)]
    print("sentences:", len(pieces))
    made = {"package": __version__, "python": sys.version.split()[0], "unicode": unicodedata.unidata_version}
    lines = [f' "{k}": {json.dumps(v)}' for k, v in {"made_with": made}.items()]
    dump = lambda rows: "[\n" + ",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in rows) + "\n]"
    lines.append(' "normalize": {\n' + ",\n".join(json.dumps(k) + ": " + dump(v) for k, v in cases.items()) + "\n}")
    lines.append(' "sentences": ' + dump(pieces))
    text = "{\n" + ",\n".join(lines) + "\n}\n"
    text = re.sub("[\u00ad\u200b-\u200f\u2028\u2029\u2060\ufeff\ue000]", lambda m: "\\u%04x" % ord(m[0]), text)      # invisible ones as escapes
    (HERE / "textrules_cases.json").write_text(text, encoding="utf-8", newline="\n")
    assert json.loads(text)["sentences"] == pieces
    print(sum(map(len, cases.values())), "texts and", len(pieces), "cuts,", round(len(text.encode()) / 1e6, 2), "MB")


if __name__ == "__main__":
    main()
