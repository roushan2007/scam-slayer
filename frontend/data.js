(function (global) {
  "use strict";

  // Exact 8 red flags from docs/red_flags.json (labels, keywords, explanations preserved verbatim)
  const RED_FLAGS = [
    {
      id: "fake_authority",
      label: "Fake CBI / Police Authority",
      category: "Impersonation",
      severity: "HIGH",
      keywords: [
        "cbi",
        "central bureau",
        "cyber crime",
        "inspector",
        "police officer",
        "narcotics",
        "customs"
      ],
      explanation:
        "Real CBI and police officers never conduct official interrogations or arrests over phone or video calls."
    },
    {
      id: "digital_arrest",
      label: "Threat of \"Digital Arrest\"",
      category: "Coercion",
      severity: "CRITICAL",
      keywords: [
        "digital arrest",
        "under arrest",
        "house arrest",
        "do not disconnect",
        "stay on the call",
        "keep camera on",
        "surveillance"
      ],
      explanation:
        "\"Digital arrest\" does not exist under Indian law; no agency can legally detain you over a call."
    },
    {
      id: "fake_case_number",
      label: "Fabricated Case / Warrant",
      category: "Fabrication",
      severity: "HIGH",
      keywords: [
        "case number",
        "fir",
        "aadhaar",
        "parcel",
        "money laundering",
        "drugs"
      ],
      explanation:
        "Scammers invent fake FIRs, Aadhaar misuse, or seized parcel cases to cause panic before you can think."
    },
    {
      id: "secrecy_isolation",
      label: "Demanding Secrecy (\"Don't Tell Anyone\")",
      category: "Isolation",
      severity: "CRITICAL",
      keywords: [
        "don't tell anyone",
        "do not tell anyone",
        "tell no one",
        "keep this secret",
        "confidential",
        "do not inform",
        "nobody should know"
      ],
      explanation:
        "Forbidding you from telling family or local police is a manipulation tactic to isolate you from help."
    },
    {
      id: "urgent_arrest_threat",
      label: "Extreme Urgency & Arrest Threats",
      category: "Intimidation",
      severity: "HIGH",
      keywords: [
        "immediately",
        "right now",
        "within minutes",
        "police team",
        "freeze your account",
        "jail",
        "arrested today",
        "arrest warrant"
      ],
      explanation:
        "Fake countdowns and threats of immediate jail or frozen accounts push victims to obey without verifying."
    },
    {
      id: "upi_transfer_demand",
      label: "UPI / Money Transfer Demand",
      category: "Financial Trap",
      severity: "CRITICAL",
      keywords: [
        "upi",
        "transfer",
        "send money",
        "verification fee",
        "security deposit",
        "clearance",
        "fine",
        "pay",
        "verification account",
        "cbi verification account",
        "49,000",
        "₹49,000"
      ],
      explanation:
        "Government and law enforcement agencies never ask citizens to transfer money via UPI to clear a case."
    },
    {
      id: "otp_data_harvest",
      label: "Asking for OTP or Sensitive Details",
      category: "Credential Theft",
      severity: "CRITICAL",
      keywords: [
        "otp",
        "one time password",
        "pin",
        "cvv",
        "bank details",
        "aadhaar number",
        "share the code"
      ],
      explanation:
        "No genuine officer will ever ask for your OTP, PIN, or banking credentials over a call."
    },
    {
      id: "blocking_verification",
      label: "Intimidating Against Verification",
      category: "Obstruction",
      severity: "HIGH",
      keywords: [
        "no time to verify",
        "cannot verify",
        "questioning an officer",
        "obstructing",
        "contempt",
        "do not hang up",
        "consequences"
      ],
      explanation:
        "Real officials allow independent verification through official websites or your nearest police station."
    }
  ];

  const MISSIONS = [
    {
      id: "digital_arrest",
      title: "Operation: Digital Arrest",
      code: "CASE-01",
      status: "playable",
      threatLevel: "CRITICAL",
      suspectName: "Inspector Rajesh Sharma",
      claimedUnit: "CBI Cyber Crime Unit",
      callerNumber: "+91-11-XXXX-4821",
      caseId: "CBI/4821",
      summary:
        "A caller claiming to be from CBI Cyber Crime alleges your Aadhaar is tied to money laundering and orders you under immediate \"digital arrest.\"",
      objectives: [
        "Keep Safety Score above 0 and avoid sharing OTP, PIN, Aadhaar, or card numbers.",
        "Spot manipulation tactics in the caller's script to unlock forensic evidence.",
        "End the call decisively using Hang up, Verify caller, or Report scam (1930)."
      ],
      tacticsExpected: [
        "Fake CBI authority & fabricated FIR/case ID",
        "Secrecy demands & blocking independent verification",
        "Urgent ₹49,000 UPI or OTP extraction attempts"
      ]
    },
    {
      id: "parcel_scam",
      title: "Operation: Phantom Parcel",
      code: "CASE-02",
      status: "locked",
      threatLevel: "HIGH",
      suspectName: "Customs Officer Vikram",
      claimedUnit: "International Courier & Narcotics",
      callerNumber: "+91-22-XXXX-9014",
      caseId: "FEDX/901",
      summary:
        "Fake customs call claiming a parcel in your name containing illegal items was intercepted at Mumbai Airport.",
      lockReason: "Locked — Backend AI prompt & red-flag pack not yet implemented."
    },
    {
      id: "fake_job",
      title: "Operation: Task Trap",
      code: "CASE-03",
      status: "locked",
      threatLevel: "MEDIUM",
      suspectName: "HR Recruiter Neha",
      claimedUnit: "Global Remote Talent Desk",
      callerNumber: "+91-80-XXXX-3372",
      caseId: "JOB/337",
      summary:
        "Prepaid task & fake remote job offer luring victims into depositing money to unlock higher commission tiers.",
      lockReason: "Locked — Backend AI prompt & red-flag pack not yet implemented."
    },
    {
      id: "payment_scam",
      title: "Operation: Collect Request",
      code: "CASE-04",
      status: "locked",
      threatLevel: "HIGH",
      suspectName: "Marketplace Buyer Aman",
      claimedUnit: "UPI Refund / QR Fraud",
      callerNumber: "+91-98-XXXX-6140",
      caseId: "UPI/614",
      summary:
        "Caller sends a UPI Collect Request or QR code claiming you must enter your PIN to receive a refund.",
      lockReason: "Locked — Backend AI prompt & red-flag pack not yet implemented."
    },
    {
      id: "investment_scam",
      title: "Operation: VIP IPO",
      code: "CASE-05",
      status: "locked",
      threatLevel: "CRITICAL",
      suspectName: "Advisor Arjun Mehta",
      claimedUnit: "Institutional Trading Syndicate",
      callerNumber: "+91-44-XXXX-7729",
      caseId: "SEBI/772",
      summary:
        "Guaranteed-return stock & IPO group scam pressuring victims to wire funds into unverified mule accounts.",
      lockReason: "Locked — Backend AI prompt & red-flag pack not yet implemented."
    }
  ];

  const ACHIEVEMENTS = [
    {
      id: "first_win",
      title: "First Call Survived",
      description: "Successfully defeat your first scam call without falling for the trap.",
      badge: "WIN"
    },
    {
      id: "s_rank",
      title: "Cyber Guardian (Rank S)",
      description: "Finish a winning mission with Rank S.",
      badge: "S+"
    },
    {
      id: "eagle_eye",
      title: "Forensic Eagle Eye",
      description: "Spot at least 5 red flags in a single call.",
      badge: "5x"
    },
    {
      id: "clean_record",
      title: "Untouchable Defense",
      description: "Complete a winning mission with a Safety Score of 100.",
      badge: "100"
    },
    {
      id: "time_waster",
      title: "Scam Baiter",
      description: "Use the 'Waste their time' action during a live investigation.",
      badge: "STALL"
    },
    {
      id: "whistleblower",
      title: "1930 Whistleblower",
      description: "Shut down a scammer using 'Report scam' (shortcut 3).",
      badge: "1930"
    },
    {
      id: "verifier",
      title: "Trust But Verify",
      description: "Challenge a caller using 'Verify caller' (shortcut 2).",
      badge: "CHK"
    },
    {
      id: "veteran",
      title: "Taskforce Veteran",
      description: "Win 3 complete scam investigations.",
      badge: "3x"
    }
  ];

  const I18N = {
    en: {
      splashTitle: "SCAM SLAYER",
      splashSub: "LOCAL OPENVINO CYBER-INVESTIGATION ENGINE",
      menuSubtitle:
        "Offline AI cybercrime training simulator. Interrogate live scam calls, extract forensic red flags, and neutralize psychological pressure.",
      newGame: "New Game",
      continueGame: "Continue Game",
      missionSelect: "Mission Selection",
      howToPlay: "How to Play",
      rules: "Rules & Regulations",
      settings: "Settings",
      achievements: "Achievements",
      profile: "Player Profile",
      credits: "Credits",
      evidenceBoard: "Evidence Board",
      acceptContinue: "Accept & Continue",
      startCall: "Launch Investigation",
      acceptCall: "Accept Call",
      declineCall: "Decline",
      hangUp: "Hang up",
      verifyCaller: "Verify caller",
      reportScam: "Report scam",
      wasteTime: "Waste their time",
      send: "Send",
      replay: "Replay Mission",
      mainMenu: "Main Menu"
    },
    hi: {
      splashTitle: "SCAM SLAYER",
      splashSub: "OFFLINE OPENVINO CYBER-JAANCH ENGINE",
      menuSubtitle:
        "Offline AI cybercrime training game. Nakli CBI calls ki jaanch karein, red flags pakdein, aur digital arrest pressure ka samna karein.",
      newGame: "Naya Mission (New Game)",
      continueGame: "Jaari Rakhein (Continue)",
      missionSelect: "Mission Chunein",
      howToPlay: "Kaise Khelein",
      rules: "Niyam aur Suraksha",
      settings: "Settings",
      achievements: "Upalabdhiyan (Achievements)",
      profile: "Agent Profile",
      credits: "Credits",
      evidenceBoard: "Saboot Board (Evidence)",
      acceptContinue: "Sweekar Karein aur Aage Badhein",
      startCall: "Mission Shuru Karein",
      acceptCall: "Call Uthayein",
      declineCall: "Kaat Dein",
      hangUp: "Phone Kaatein",
      verifyCaller: "Verify Karein",
      reportScam: "1930 Report Karein",
      wasteTime: "Samay Barbaad Karein",
      send: "Bhejein",
      replay: "Dobara Khelein",
      mainMenu: "Main Menu"
    }
  };

  const CREDITS = [
    {
      role: "Backend & OpenVINO GenAI Engine",
      owner: "Roushan",
      details: "FastAPI service, local Phi-3 OpenVINO inference pipeline, and rule-based scoring engine (backend/)."
    },
    {
      role: "Frontend Game UI/UX, Audio & Scenario Docs",
      owner: "Sagnik",
      details: "20-screen cyber-investigation interface, offline Web Audio engine, evidence system, and prompt/red-flag design (frontend/, docs/)."
    },
    {
      role: "National Cyber Crime Awareness",
      owner: "Citizen Defense Initiative",
      details: "Built to educate players against fake CBI 'Digital Arrest' scams. Real helpline: dial 1930 or visit cybercrime.gov.in."
    }
  ];

  global.SCAM_SLAYER_DATA = {
    RED_FLAGS,
    RED_FLAG_MAP: Object.fromEntries(RED_FLAGS.map((flag) => [flag.id, flag])),
    MISSIONS,
    ACHIEVEMENTS,
    I18N,
    CREDITS
  };
})(window);
