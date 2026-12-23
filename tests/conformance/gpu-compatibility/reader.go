package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
)

type document struct {
	SchemaVersion string `json:"schemaVersion"`
	Status        string `json:"status"`
	Reason        string `json:"reason"`
	Requirement   struct {
		Cuda string `json:"cuda"`
	} `json:"requirement"`
	Driver struct {
		Minimum string `json:"minimum"`
	} `json:"driver"`
	Evidence []struct {
		Source struct {
			URL string `json:"url"`
		} `json:"source"`
	} `json:"evidence"`
}
type expected struct {
	SchemaVersion string   `json:"schemaVersion"`
	Status        string   `json:"status"`
	Reason        string   `json:"reason"`
	RequiredCuda  string   `json:"requiredCuda"`
	DriverMinimum string   `json:"driverMinimum"`
	SourceURLs    []string `json:"sourceUrls"`
}

func read(dir, name string, into any) {
	data, err := os.ReadFile(filepath.Join(dir, name))
	if err != nil {
		panic(err)
	}
	if err := json.Unmarshal(data, into); err != nil {
		panic(err)
	}
}

func main() {
	dir := "."
	if len(os.Args) > 1 {
		dir = os.Args[1]
	}
	var doc document
	var exp expected
	read(dir, "positive.json", &doc)
	read(dir, "expected.json", &exp)
	urls := []string{}
	for _, entry := range doc.Evidence {
		urls = append(urls, entry.Source.URL)
	}
	if doc.SchemaVersion != exp.SchemaVersion || doc.Status != exp.Status || doc.Reason != exp.Reason ||
		doc.Requirement.Cuda != exp.RequiredCuda || doc.Driver.Minimum != exp.DriverMinimum ||
		!slices.Equal(urls, exp.SourceURLs) {
		fmt.Fprintln(os.Stderr, "gpu-compatibility Go reader mismatch")
		os.Exit(1)
	}
	fmt.Println("ok gpu-compatibility go")
}
