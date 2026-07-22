#!/bin/bash
pkill -9 -f "python3 backend.py"
pkill -9 -f "react-scripts"
sleep 2
echo "Starting backend on port 3002..."
python3 backend.py &
sleep 3
echo "Starting React on port 3000..."
npm start
