import dns from 'dns/promises';

async function run() {
  const targetIp = '2406:da12:1f1:f800:7b97:186f:bb30:3c1b';
  console.log("Using hardcoded IPv6 address:", targetIp);

  console.log("Fetching AWS IP ranges...");
  const res = await fetch('https://ip-ranges.amazonaws.com/ip-ranges.json');
  const data = await res.json();
  console.log("Searching IPv6 prefixes...");

  // Minimal IPv6 matching logic: check prefix compatibility
  // Target IP starts with "2406:da12:01f1"
  // Let's filter prefixes starting with "2406:da12"
  const matches = data.ipv6_prefixes.filter(p => {
    return p.ipv6_prefix.startsWith('2406:da12');
  });

  console.log(`Found ${matches.length} matches starting with 2406:da12:`);
  for (const m of matches) {
    console.log(`Region: ${m.region} | Prefix: ${m.ipv6_prefix} | Service: ${m.service}`);
  }
}

run().catch(console.error);
