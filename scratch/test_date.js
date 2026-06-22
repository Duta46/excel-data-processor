const getDaysInMonth = (date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDay = firstDay.getDay(); // 0 = Sunday

    const days = [];

    // Add empty slots for previous month
    for (let i = 0; i < startingDay; i++) {
      days.push(null);
    }

    // Add days of current month
    for (let i = 1; i <= daysInMonth; i++) {
      days.push(new Date(year, month, i));
    }

    return days;
  };

  const april2026 = new Date(2026, 3, 1); // Month 3 is April
  const days = getDaysInMonth(april2026);
  console.log("Days length:", days.length);
  console.log("Starting day:", new Date(2026, 3, 1).getDay());
  console.log("Days in month:", new Date(2026, 4, 0).getDate());
